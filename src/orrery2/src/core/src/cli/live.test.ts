// Health asked of Prometheus instead of read from a file.
import { describe, expect, it } from "vitest";
import { hostId, unitId, type Fact } from "../facts";
import type { Snapshot } from "../extract/extract";
import { connectionFault, run, type World } from "./cli";
import { observerLines } from "./layers";

const src = { kind: "declared", rev: "abc1234def" } as const;
const drain = unitId("vik", "bus-drain.service");
const SNAPSHOT: Snapshot = {
  rev: "abc1234def",
  dirty: false,
  flake: "x",
  at: "2026-12-20T01:00:00.000Z",
  facts: [
    ...["vik", "cerberus"].map((name): Fact => ({
      subject: hostId(name),
      predicate: "is",
      object: "host",
      source: src,
    })),
    { subject: drain, predicate: "is", object: "service", source: src },
    { subject: drain, predicate: "on", object: hostId("vik"), source: src },
  ],
};
const URL_ = "https://prom.example.test";
const SEEN = Date.parse("2026-12-20T01:08:00.000Z") / 1000;
const answer = (...hosts: string[]) =>
  JSON.stringify({
    status: "success",
    data: {
      resultType: "matrix",
      result: hosts.map((host) => ({
        metric: { host, section: "bus", name: "bus-drain lag" },
        values: [[SEEN, "0"]],
      })),
    },
  });

function world(
  argv: string[],
  env: Record<string, string> = { ORRERY_HEALTH_URL: URL_ },
  over: Partial<World> = {},
) {
  const out: string[] = [],
    err: string[] = [],
    asked: string[] = [],
    written: string[] = [];
  const w: World = {
    argv: [...argv, "--flake", "/fleet"],
    env,
    out: (text) => void out.push(text),
    err: (text) => void err.push(text),
    now: () => new Date("2026-12-20T01:10:00.000Z"),
    extract: async () => SNAPSHOT,
    load: async () => SNAPSHOT,
    save: async () => "/state/x.jsonl",
    write: async (_path, text) => void written.push(text),
    read: async () => null,
    append: async () => {},
    get: async (url) => {
      asked.push(url);
      return answer("vik", "stranger");
    },
    user: () => "tester",
    ...over,
  };
  return {
    w,
    out: () => out.join(""),
    err: () => err.join(""),
    asked,
    written,
  };
}

describe("live health", () => {
  it("answers why-red with no file, and says how old the run is", async () => {
    const t = world(["why-red", "vik"]);
    expect(await run(t.w)).toBe(0);
    expect(t.out()).toContain("fail  bus / bus-drain lag");
    expect(t.out()).toContain("about bus-drain.service");
    expect(t.out()).toContain("doctor on vik, seen 2 minutes ago\n");
    expect(t.err()).toBe("");
  });

  it("is asked for by the flag too, which wins over the setting", async () => {
    const t = world(["dark", "vik", "--health-url", "https://other.test"]);
    expect(await run(t.w)).toBe(0);
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0]).toMatch(/^https:\/\/other\.test\/api\/v1\/query/);
  });

  it("is never asked for when nobody configured it, or by a question that does not use it", async () => {
    for (const ORRERY_HEALTH_URL of ["", " ", "${user_config.x}"]) {
      const t = world(["dark", "vik"], { ORRERY_HEALTH_URL });
      await run(t.w);
      expect(t.asked).toEqual([]);
      expect(t.err()).toBe("");
    }
    for (const argv of [["stops", "vik/bus-drain"], ["hosts"]]) {
      const t = world(argv);
      expect(await run(t.w)).toBe(0);
      expect(t.asked).toEqual([]);
    }
  });

  it("gives way to a file named for the host", async () => {
    const t = world(["why-red", "vik", "--health", "vik=/s.tsv"], undefined, {
      read: async () => ({
        text: "gpu\ttemperature\twarn\n__complete__\t__complete__\tok\n",
        modified: new Date("2026-12-20T00:10:00.000Z"),
      }),
    });
    await run(t.w);
    expect(t.out()).toContain("gpu / temperature");
    expect(t.out()).not.toContain("bus-drain lag");
    expect(t.out()).toContain("seen 60 minutes ago");
  });

  it("does not stand in for a named file that cannot be read", async () => {
    const t = world(["why-red", "vik", "--health", "vik=/gone.tsv"]);
    await run(t.w);
    expect(t.err()).toContain("cannot read /gone.tsv");
    expect(t.out()).toContain("no doctor run for vik is loaded");
  });

  it("that cannot be reached is said, with what to try, and never read as healthy", async () => {
    const get = async (): Promise<string> => {
      throw new Error("no answer in 5 seconds");
    };
    const t = world(["dark", "vik"], undefined, { get });
    expect(await run(t.w)).toBe(0);
    expect(t.err()).toBe(
      "skipped: live health from https://prom.example.test: no answer in 5 seconds. Check that it is a Prometheus and this machine can reach it, or pass --health <host>=<sink file>\n",
    );
    expect(t.out()).toContain("no doctor run for vik is loaded");
    expect(t.out()).not.toContain("doctor on vik");
  });

  it("with an address it will not use says to fix the address, and asks nothing", async () => {
    const t = world(["dark", "vik"], {
      ORRERY_HEALTH_URL: "https://me:tok3n@prom.example.test",
    });
    expect(await run(t.w)).toBe(0);
    expect(t.asked).toEqual([]);
    expect(t.err()).toBe(
      "skipped: live health: the address in --health-url or ORRERY_HEALTH_URL cannot be used. Give an http or https address with no user, password or query in it\n",
    );
  });

  it("says when the host asked about sent nothing", async () => {
    const t = world(["why-red", "cerberus"]);
    await run(t.w);
    expect(t.err()).toBe(
      "skipped: live health for cerberus: no doctor run in the last 15 minutes\n",
    );
  });

  it("goes into the map's file for the hosts the snapshot has", async () => {
    const t = world(["export", "--out", "/o"]);
    expect(await run(t.w)).toBe(0);
    expect(JSON.parse(t.written[0]!).layers).toEqual([
      {
        kind: "health",
        host: "vik",
        at: "2026-12-20T01:08:00.000Z",
        complete: true,
        unread: 0,
      },
    ]);
  });
});

describe("doctor, on live health", () => {
  const sources = { health: [], healthUrl: undefined, notes: undefined };
  const now = new Date("2026-12-20T01:10:00.000Z");

  it("names each host it has a run for, and its age", async () => {
    expect(await observerLines(world([]).w, sources, now)).toEqual([
      "ok    live health from https://prom.example.test: stranger 1 check, seen 2 minutes ago; vik 1 check, seen 2 minutes ago",
      "ok    notes: no file configured (--notes or ORRERY_NOTES)",
    ]);
  });

  it("fails when it cannot be read, and warns when no host has sent any", async () => {
    const down = world([], undefined, {
      get: async () => Promise.reject(new Error("HTTP 502")),
    });
    expect((await observerLines(down.w, sources, now))[0]).toBe(
      "fail  live health from https://prom.example.test: HTTP 502. Check that it is a Prometheus and this machine can reach it, or pass --health <host>=<sink file>",
    );
    const empty = world([], undefined, { get: async () => answer() });
    expect((await observerLines(empty.w, sources, now))[0]).toBe(
      "warn  live health from https://prom.example.test: no host sent a doctor run in the last 15 minutes. Check that net_check carries a host label there",
    );
  });
});

describe("why a connection failed", () => {
  const fetchFailed = (cause: unknown) =>
    Object.assign(new TypeError("fetch failed"), { cause });

  it("is said in words with the short code, never a library's internals", () => {
    const tls = Object.assign(
      new Error("4022CAF7:error:0A000438:SSL routines:ssl3_read_bytes"),
      { code: "ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR" },
    );
    expect(connectionFault(fetchFailed(tls))).toBe(
      "could not connect (ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR)",
    );
    expect(connectionFault(fetchFailed(undefined))).toBe("could not connect");
    expect(connectionFault(fetchFailed(new Error("unexpected redirect")))).toBe(
      "it redirects elsewhere, and orrery asks only the address given",
    );
    expect(connectionFault(new DOMException("x", "TimeoutError"))).toBe(
      "no answer in 5 seconds",
    );
  });
});
