// Deferred minors, each one a small lie told to somebody.
import { describe, expect, it } from "vitest";
import { run, type World } from "./cli/cli";
import type { Snapshot } from "./extract/extract";
import { hostId, unitId, type Fact, type Predicate, type Value } from "./facts";
import { readSink } from "./observe";

describe("a health file written on Windows line endings", () => {
  it("reads as the finished run it is", () => {
    const sink = readSink(
      "web\tthe site answers\tok\r\n__complete__\t__complete__\tok\r\n",
      "vik",
      "2026-12-20T01:00:00.000Z",
    );
    expect(sink.complete).toBe(true);
    expect(sink.unread).toBe(0);
    expect(
      sink.facts.filter((fact) => fact.predicate === "health")
                .map((fact) => fact.object),
    ).toEqual(["ok"]);
  });
});

const u = (name: string) => unitId("vik", name);
function snap(rev: string, prints: Record<string, string>): Snapshot {
  const source = { kind: "declared", rev } as const;
  const say = (subject: string, predicate: Predicate, object: Value): Fact => ({
    subject,
    predicate,
    object,
    source,
  });
  return {
    rev,
    dirty: false,
    flake: "x",
    at: "2026-12-20T01:00:00.000Z",
    facts: [
      say(hostId("vik"), "is", "host"),
      ...Object.entries(prints).flatMap(([name, print]) => [
        say(u(name), "is", name.endsWith(".target") ? "target" : "service"),
        say(u(name), "on", hostId("vik")),
        say(u(name), "fingerprint", print),
        ...(name === "a-reloads.service"
          ? [say(u(name), "reload-if-changed", true)]
          : []),
      ]),
      say(u("m-leans.service"), "requires", u("z-restarts.service")),
    ],
  };
}
const OLD = snap("old1111", {
  "a-reloads.service": "1",
  "b-gone.service": "1",
  "m-leans.service": "1",
  "t.target": "1",
  "z-restarts.service": "1",
});
const NEW = snap("new2222", {
  "a-reloads.service": "2",
  "m-leans.service": "1",
  "t.target": "2",
  "z-restarts.service": "2",
});
async function diff(...extra: string[]): Promise<[number, string, string]> {
  let out = "";
  let err = "";
  const world = {
    argv: ["diff", "old1111", "--rev", "new2222", ...extra],
    out: (text: string) => {
      out += text;
    },
    err: (text: string) => {
      err += text;
    },
    now: () => new Date("2026-12-20T02:00:00Z"),
    load: async (_flake: string, rev?: string) =>
      rev === "old1111" ? OLD : NEW,
    env: {},
    read: async () => null,
  } as unknown as World;
  return [await run(world), out, err];
}

describe("diff", () => {
  it("lists what stops before what only reloads or starts again", async () => {
    const [, out] = await diff();
    const order = out.split("\n")
                     .map((line) => line.trim().split(/\s+/)[0])
                     .filter((word) => word?.includes("."));
    expect(order).toEqual([
      "b-gone.service",
      "z-restarts.service",
      "m-leans.service",
      "a-reloads.service",
      "t.target",
    ]);
  });

  it("refuses a host neither snapshot holds, and names the ones they do", async () => {
    const [code, out, err] = await diff("--host", "nope");
    expect(code).toBe(2);
    expect(out).toBe("");
    expect(err).toBe("no host named nope in either snapshot. Hosts: vik\n");
  });
});
