import { describe, expect, it } from "vitest";
import { hostId, moduleId, unitId, type Fact, type Predicate } from "../facts";
import type { Snapshot } from "../extract/extract";
import { parseArgs, run, type World } from "./cli";

const src = { kind: "declared", rev: "abc1234def" } as const;
const u = (name: string, host = "vik") => unitId(host, name);
const rel = (from: string, predicate: Predicate, to: string): Fact => ({
  subject: from,
  predicate,
  object: to,
  source: src,
});
const is = (id: string, kind: string): Fact => ({
  subject: id,
  predicate: "is",
  object: kind,
  source: src,
});

const SNAPSHOT: Snapshot = {
  rev: "abc1234def",
  dirty: false,
  flake: "~/fleet/nix",
  at: "2026-12-20T01:00:00.000Z",
  facts: [
    is(hostId("vik"), "host"),
    is(u("schema.service"), "service"),
    is(u("night.service"), "service"),
    is(u("web.service"), "service"),
    is(u("web.service", "box"), "service"),
    rel(u("night.service"), "requires", u("schema.service")),
    rel(u("web.service"), "wants", u("schema.service")),
    rel(u("night.service"), "declared-in", moduleId("nix/nixos/night.nix")),
  ],
};

function world(argv: string[], over: Partial<World> = {}) {
  const out: string[] = [],
    err: string[] = [],
    saved: Snapshot[] = [];
  const w: World = {
    argv,
    out: (text) => {
      out.push(text);
    },
    err: (text) => {
      err.push(text);
    },
    now: () => new Date("2026-12-20T01:10:00.000Z"),
    extract: async () => SNAPSHOT,
    load: async () => SNAPSHOT,
    save: async (_flake, snapshot) => {
      saved.push(snapshot);
      return "/state/abc1234def.jsonl";
    },
    read: async () => null,
    append: async () => {},
    env: {},
    user: () => "tester",
    ...over,
  };
  return { w, out: () => out.join(""), err: () => err.join(""), saved };
}

describe("parseArgs", () => {
  it("reads a command, its subject and its flags in any order", () => {
    expect(
      parseArgs([
        "stops",
        "vik/schema",
        "--json",
        "--flake",
        "../nix",
        "--rev",
        "abc",
      ]),
    ).toEqual({
      command: "stops",
      subject: "vik/schema",
      flake: "../nix",
      rev: "abc",
      out: undefined,
      health: [],
      notes: undefined,
      text: "",
      json: true,
      because: false,
      fresh: false,
    });
    expect(parseArgs(["--because", "show", "night"])).toMatchObject({
      command: "show",
      subject: "night",
      flake: undefined,
      because: true,
    });
  });

  it("refuses a command it does not have, a flag it does not know, and a query with no subject", () => {
    expect(parseArgs(["launch", "x"])).toMatch(/unknown command launch/);
    expect(parseArgs(["stops", "x", "--force"])).toMatch(
      /unknown flag --force/,
    );
    // Only the name: a value given with = may be a URL with a token in it.
    expect(
      parseArgs(["stops", "x", "--flake=https://tok3n@example.test/f"]),
    ).toBe("unknown flag --flake; give its value as the next word");
    expect(parseArgs(["stops", "x", "--weird=tok3n"])).toBe(
      "unknown flag --weird",
    );
    expect(parseArgs(["stops"])).toMatch(/stops needs something to ask about/);
    expect(parseArgs([])).toMatch(/usage/);
  });
});

describe("orrery2", () => {
  it("says what stops, what it came through, and what was left running", async () => {
    const t = world(["stops", "vik/schema"]);
    expect(await run(t.w)).toBe(0);
    expect(t.out()).toBe(
      "stopping schema.service on vik also stops:\n"
        + "  night.service  requires  schema.service\n"
        + "1 units want or order after these and keep running: web.service\n"
        + "snapshot abc1234, 10 minutes old\n",
    );
  });

  it("says so plainly when nothing would stop", async () => {
    const t = world(["stops", "vik/night"]);
    await run(t.w);
    expect(t.out()).toBe(
      "nothing requires, binds to or is part of night.service on vik.\nsnapshot abc1234, 10 minutes old\n",
    );
  });

  it("answers needs and where", async () => {
    const needsRun = world(["needs", "night"]);
    await run(needsRun.w);
    expect(needsRun.out()).toContain(
      "night.service on vik stops if any of these stop:\n  schema.service  because  night.service  requires  it\n",
    );
    const whereRun = world(["where", "night"]);
    await run(whereRun.w);
    expect(whereRun.out()).toContain(
      "night.service on vik is declared in:\n  nix/nixos/night.nix\n",
    );
  });

  it("shows every fact about a thing, with its source", async () => {
    const t = world(["show", "vik/schema"]);
    await run(t.w);
    expect(t.out()).toBe(
      "schema.service on vik\n"
        + "  is           service        (declared)\n"
        + "  <- requires  night.service  (declared)\n"
        + "  <- wants     web.service    (declared)\n"
        + "snapshot abc1234, 10 minutes old\n",
    );
  });

  it("prints the whole answer as JSON, with the facts it stands on and the snapshot it read", async () => {
    const t = world(["stops", "vik/schema", "--json"]);
    await run(t.w);
    const answer = JSON.parse(t.out());
    expect(answer.subject).toBe(u("schema.service"));
    expect(answer.rows).toEqual([
      {
        unit: u("night.service"),
        via: "requires",
        through: u("schema.service"),
      },
    ]);
    expect(answer.because).toEqual([
      rel(u("night.service"), "requires", u("schema.service")),
    ]);
    expect(answer.snapshot).toEqual({
      rev: "abc1234def",
      dirty: false,
      at: "2026-12-20T01:00:00.000Z",
    });
  });

  it("lists the facts behind an answer when asked why", async () => {
    const t = world(["stops", "vik/schema", "--because"]);
    await run(t.w);
    expect(t.out()).toContain(
      "because:\n  unit:vik/night.service  requires  unit:vik/schema.service  (declared at abc1234)\n",
    );
  });

  it("asks which one when a name is on several hosts, and exits 2", async () => {
    const t = world(["stops", "web"]);
    expect(await run(t.w)).toBe(2);
    expect(t.err()).toBe(
      "web names 2 things: box/web.service, vik/web.service. Say which, as host/name.\n",
    );
    expect(t.out()).toBe("");
  });

  it("says a name is unknown, with the snapshot it looked in, and exits 2", async () => {
    const t = world(["stops", "nope"]);
    expect(await run(t.w)).toBe(2);
    expect(t.err()).toBe(
      "nothing named nope in snapshot abc1234. Try 'orrery2 show <host>' to see what is there.\n",
    );
  });

  it("says how to take a snapshot when there is none, and exits 1", async () => {
    const t = world(["stops", "x", "--flake", "../nix"], {
      load: async () => null,
    });
    expect(await run(t.w)).toBe(1);
    expect(t.err()).toBe(
      "no snapshot for ../nix yet. Take one with: orrery2 snapshot ../nix\n",
    );
  });

  it("takes a snapshot, saves it, and says what it holds", async () => {
    const t = world(["snapshot", "../nix"]);
    expect(await run(t.w)).toBe(0);
    expect(t.saved).toEqual([SNAPSHOT]);
    expect(t.out()).toBe(
      "snapshot abc1234: 8 facts about 5 things, in /state/abc1234def.jsonl\n",
    );
  });

  it("evaluates first when asked for a fresh answer", async () => {
    let extracted = 0;
    const t = world(["stops", "vik/schema", "--fresh"], {
      extract: async () => {
        extracted += 1;
        return SNAPSHOT;
      },
      load: async () => null,
    });
    expect(await run(t.w)).toBe(0);
    expect([extracted, t.saved.length]).toEqual([1, 1]);
  });

  it("warns that a dirty tree's snapshot is of uncommitted work", async () => {
    const t = world(["stops", "vik/schema"], {
      load: async () => ({
        ...SNAPSHOT,
        rev: "dirty-0123456789abcdef",
        dirty: true,
      }),
    });
    await run(t.w);
    expect(t.out()).toContain(
      "snapshot dirty-0123456789abcdef of an uncommitted tree, 10 minutes old\n",
    );
  });

  it("prints usage and exits 2 on a bad command line", async () => {
    const t = world(["launch"]);
    expect(await run(t.w)).toBe(2);
    expect(t.err()).toContain("unknown command launch");
    expect(t.err()).toContain("usage: orrery2");
  });
});
