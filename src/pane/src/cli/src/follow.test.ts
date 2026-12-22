import { expect, test } from "vitest";
import type { Look, Stream } from "./follow.js";
import { followDeploys } from "./follow.js";
import { HELLO } from "./remote.js";

const entry = (
  run: string,
  text: string,
  cursor: string,
  extra: object = {},
): string =>
  JSON.stringify({
    MESSAGE: text,
    _PID: "9",
    _SYSTEMD_INVOCATION_ID: run,
    __CURSOR: cursor,
    ...extra,
  });
const ended = (run: string, result: string, cursor: string): string =>
  JSON.stringify({
    MESSAGE: "systemd's line",
    _PID: "1",
    INVOCATION_ID: run,
    JOB_TYPE: "start",
    JOB_RESULT: result,
    __CURSOR: cursor,
  });

const about = (run: string, text: string, cursor: string): string =>
  JSON.stringify({
    MESSAGE: text,
    _PID: "1",
    INVOCATION_ID: run,
    __CURSOR: cursor,
  });
const begins = (run: string, cursor: string): string =>
  JSON.stringify({
    MESSAGE: "Starting",
    MESSAGE_ID: "7d4958e842da4a758f6c1cdc7b36dcc5",
    _PID: "1",
    INVOCATION_ID: run,
    __CURSOR: cursor,
  });

type Connection = string[] | "drop" | { quietMs: number };

// Each connection is the host's hello, a list of lines, and then a dropped ssh. "drop" is one that never connected.
async function follow(options: {
  looks: (Look | undefined)[];
  connections: Connection[];
  patienceMs?: number;
  thenAlways?: Connection;
}) {
  const said: string[] = [];
  const asked: Stream[] = [];
  let clock = 0;
  const outcome = await followDeploys(
    { target: "vik", unit: "fleet-deploy@vik.service", from: "vik" },
    {
      look: () =>
        Promise.resolve(
          options.looks.length > 1 ? options.looks.shift() : options.looks[0],
        ),
      async *stream(where) {
        asked.push(where);
        const next = options.connections.shift() ?? options.thenAlways;
        if (next === undefined || next === "drop") return;
        yield HELLO;
        if ("quietMs" in next) {
          clock += next.quietMs;
          return;
        }
        yield* next;
      },
      say: (line) => said.push(line),
      sleep: (ms) => {
        clock += ms;
        return Promise.resolve();
      },
      now: () => clock,
    },
    { patienceMs: options.patienceMs ?? 60_000 },
  );
  return { outcome, said, asked };
}
const running: Look = { run: "a", since: 100, now: 105 };
const idle: Look = { run: undefined, since: undefined, now: 200 };

test("a running deploy is shown from its start, and a good end is a good end", async () => {
  const { outcome, said, asked } = await follow({
    looks: [running],
    connections: [
      [
        entry("a", "building", "c1"),
        entry("a", "switched", "c2"),
        ended("a", "done", "c3"),
      ],
    ],
  });
  expect(said[0]).toContain("fleet-deploy@vik.service on vik");
  expect(said[0]).toContain("running now");
  expect(said.slice(1, 3)).toEqual(["building", "switched"]);
  expect(said.at(-1)).toContain("vik deploy worked");
  expect(asked).toEqual([{ since: 100 }]);
  expect(outcome).toBe("worked");
});

test("with nothing running it says it is waiting, and starts at the next run and not yesterday's", async () => {
  const { said, asked, outcome } = await follow({
    looks: [idle],
    connections: [
      [
        entry("old", "yesterday", "c0"),
        begins("b", "c1"),
        entry("b", "hello", "c2"),
        ended("b", "done", "c3"),
      ],
    ],
  });
  expect(said).not.toContain("yesterday");
  expect(said).toContain("hello");
  expect(said[0]).toContain("not running yet");
  expect(asked).toEqual([{ since: 200 }]);
  expect(outcome).toBe("worked");
});

test("a failed deploy says so, keeps watching, and shows the next run in the same pane", async () => {
  const { said, outcome } = await follow({
    looks: [running],
    connections: [
      [
        entry("a", "boom", "c1"),
        ended("a", "failed", "c2"),
        about("a", "Consumed 6.6s CPU time", "c3"),
        begins("b", "c4"),
        entry("b", "again", "c5"),
        ended("b", "done", "c6"),
      ],
    ],
  });
  expect(said.some((line) => line.includes("vik deploy FAILED (failed)"))).toBe(
    true,
  );
  expect(said).toContain("again");
  expect(outcome).toBe("worked");
});

test("a dropped connection carries on after the last line, and repeats nothing", async () => {
  const { said, asked, outcome } = await follow({
    looks: [running],
    connections: [
      [entry("a", "one", "c1"), entry("a", "two", "c2")],
      "drop",
      [entry("a", "three", "c3"), ended("a", "done", "c4")],
    ],
  });
  expect(asked).toEqual([{ since: 100 }, { after: "c2" }, { after: "c2" }]);
  expect(said.filter((line) => ["one", "two", "three"].includes(line))).toEqual(
    ["one", "two", "three"],
  );
  expect(
    said.filter((line) => line.includes("lost the connection")).length,
  ).toBe(1);
  expect(said.some((line) => line.includes("connected again"))).toBe(true);
  expect(outcome).toBe("worked");
});

test("a connection that never comes back ends as lost, and does not call the deploy failed", async () => {
  const { said, outcome } = await follow({
    looks: [running],
    connections: [[entry("a", "one", "c1")]],
    patienceMs: 10_000,
  });
  expect(outcome).toBe("lost");
  expect(said.at(-1)).toContain("says nothing about the deploy");
  expect(said.some((line) => line.includes("FAILED"))).toBe(false);
});

test("a host that cannot be asked at all is lost too, with what to try", async () => {
  const { said, outcome } = await follow({
    looks: [undefined],
    connections: [],
    patienceMs: 10_000,
  });
  expect(outcome).toBe("lost");
  expect(said.at(-1)).toContain("pane doctor");
});

test("long quiet connections are connections, so waiting overnight is not a lost host", async () => {
  const quiet = { quietMs: 60_000 };
  const { outcome, said } = await follow({
    looks: [idle],
    patienceMs: 10_000,
    connections: [
      quiet,
      quiet,
      quiet,
      [begins("b", "c1"), ended("b", "done", "c2")],
    ],
  });
  expect(outcome).toBe("worked");
  expect(said.at(-1)).toContain("worked");
});

test("a pane that is connected again says so at once, not at the next deploy", async () => {
  const quiet = { quietMs: 1_000 };
  const { said } = await follow({
    looks: [idle],
    connections: [quiet, "drop", quiet],
    patienceMs: 10_000,
  });
  expect(said.slice(1, 3)).toEqual([
    "pane: lost the connection to vik, trying again",
    "pane: connected again to vik",
  ]);
});

test("another run's lines are not shown inside this one", async () => {
  const { said } = await follow({
    looks: [running],
    connections: [
      [
        entry("a", "mine", "c1"),
        ended("z", "failed", "c2"),
        entry("a", "still mine", "c3"),
        ended("a", "done", "c4"),
      ],
    ],
  });
  expect(said.some((line) => line.includes("FAILED"))).toBe(false);
  expect(said).toContain("still mine");
});

test("a host that does not answer at first is said to be tried, once, so the pane is not blank", async () => {
  const { said, outcome } = await follow({
    looks: [undefined, undefined, running],
    connections: [[ended("a", "done", "c1")]],
  });
  expect(said[0]).toBe("pane: no answer from vik yet, still trying");
  expect(said.filter((line) => line.includes("still trying")).length).toBe(1);
  expect(said[1]).toContain("running now");
  expect(outcome).toBe("worked");
});

test("a host that greets and hangs up every time runs out of patience too", async () => {
  const { outcome } = await follow({
    looks: [idle],
    connections: [],
    thenAlways: [],
    patienceMs: 10_000,
  });
  expect(outcome).toBe("lost");
});
