import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanFlakeRef, hostId } from "../facts";
import type { Snapshot } from "../extract/extract";
import { run, type World } from "./cli";
import { chooseFlake } from "./flake";

const HERE = cleanFlakeRef(resolve("."));
const SNAPSHOT: Snapshot = {
  rev: "abc1234def",
  dirty: false,
  flake: "x",
  at: "2026-12-20T01:00:00.000Z",
  facts: [
    {
      subject: hostId("vik"),
      predicate: "is",
      object: "host",
      source: { kind: "declared", rev: "abc1234def" },
    },
  ],
};

function world(argv: string[], over: Partial<World> = {}) {
  const out: string[] = [],
    err: string[] = [],
    asked: string[] = [];
  const w: World = {
    argv,
    out: (text) => void out.push(text),
    err: (text) => void err.push(text),
    now: () => new Date("2026-12-20T01:10:00.000Z"),
    extract: async (flake) => {
      asked.push(flake);
      return SNAPSHOT;
    },
    load: async (flake) => {
      asked.push(flake);
      return SNAPSHOT;
    },
    save: async () => "/state/abc1234def.jsonl",
    write: async () => {},
    read: async () => null,
    append: async () => {},
    env: {},
    user: () => "tester",
    ...over,
  };
  return { w, out: () => out.join(""), err: () => err.join(""), asked };
}
const flakeHere = async (path: string) =>
  path === resolve("flake.nix") ? { text: "{ }", modified: new Date(0) } : null;

describe("which flake a command is about", () => {
  it("is the one named, then ORRERY_FLAKE, then the current directory", () => {
    const env = { ORRERY_FLAKE: "/fleet" };
    expect(chooseFlake("../nix", env)).toEqual({ ref: "../nix", by: "named" });
    expect(chooseFlake(undefined, env)).toEqual({
      ref: "/fleet",
      by: "environment",
    });
    expect(chooseFlake(undefined, {})).toEqual({ ref: ".", by: "directory" });
  });

  it("treats a setting nobody filled as no setting", () => {
    for (const ORRERY_FLAKE of ["", "  ", "${user_config.orrery_flake}"])
      expect(chooseFlake(undefined, { ORRERY_FLAKE }).by).toBe("directory");
  });

  it("is the same for a query, a snapshot and an evaluation", async () => {
    const env = { ORRERY_FLAKE: "/fleet" };
    for (const argv of [["hosts"], ["snapshot"], ["hosts", "--fresh"]]) {
      const t = world(argv, { env });
      expect(await run(t.w)).toBe(0);
      expect(t.asked).toEqual(["/fleet"]);
    }
    const named = world(["snapshot", "../nix"], { env });
    await run(named.w);
    expect(named.asked).toEqual(["../nix"]);
  });
});

describe("no snapshot", () => {
  const load = async () => null;

  it("in a directory with no flake says how to name one, and never to snapshot it", async () => {
    const t = world(["dark", "vik"], { load });
    expect(await run(t.w)).toBe(1);
    expect(t.err()).toBe(
      `no flake was named, and the current directory, ${HERE}, has no flake.nix. Name the fleet's flake with --flake <ref>, or set ORRERY_FLAKE.\n`,
    );
  });

  it("in a directory with a flake offers both", async () => {
    const t = world(["dark", "vik"], { load, read: flakeHere });
    expect(await run(t.w)).toBe(1);
    expect(t.err()).toBe(
      `no snapshot for the current directory, ${HERE}, yet. Take one with: orrery2 snapshot . To ask about another flake, use --flake <ref> or set ORRERY_FLAKE.\n`,
    );
  });

  it("for the configured flake says where the setting came from", async () => {
    const t = world(["dark", "vik"], { load, env: { ORRERY_FLAKE: "/fleet" } });
    expect(await run(t.w)).toBe(1);
    expect(t.err()).toBe(
      "no snapshot for /fleet, set by ORRERY_FLAKE, yet. Take one with: orrery2 snapshot /fleet\n",
    );
  });
});

describe("orrery2 flake", () => {
  it("says which flake, what chose it, and its newest snapshot", async () => {
    const t = world(["flake"], { env: { ORRERY_FLAKE: "/fleet" } });
    expect(await run(t.w)).toBe(0);
    expect(t.out()).toBe(
      "  flake      /fleet\n"
        + "  chosen by  ORRERY_FLAKE\n"
        + "  snapshot   abc1234, 10 minutes old\n",
    );
  });

  it("says a named flake was named", async () => {
    const t = world(["flake", "--flake", "../nix"]);
    await run(t.w);
    expect(t.out()).toContain("  flake      ../nix\n  chosen by  --flake\n");
  });

  it("names the current directory in full, and how to take a first snapshot", async () => {
    const t = world(["flake"], { load: async () => null, read: flakeHere });
    expect(await run(t.w)).toBe(0);
    expect(t.out()).toBe(
      `  flake      ${HERE}\n`
        + "  chosen by  the current directory; no --flake, and ORRERY_FLAKE is not set\n"
        + "  snapshot   none yet; take one with: orrery2 snapshot .\n",
    );
  });

  it("exits 1 where there is no flake to use", async () => {
    const t = world(["flake"], { load: async () => null });
    expect(await run(t.w)).toBe(1);
    expect(t.out()).toBe("");
    expect(t.err()).toContain("has no flake.nix");
  });

  it("answers as data", async () => {
    const t = world(["flake", "--json"], { env: { ORRERY_FLAKE: "/fleet" } });
    await run(t.w);
    expect(JSON.parse(t.out())).toEqual({
      query: "flake",
      flake: "/fleet",
      chosenBy: "environment",
      snapshot: {
        rev: "abc1234def",
        dirty: false,
        at: "2026-12-20T01:00:00.000Z",
      },
    });
  });

  it("never prints a credential in a flake's URL", async () => {
    const env = { ORRERY_FLAKE: "git+https://tok3n@example.test/fleet" };
    for (const argv of [["flake"], ["flake", "--json"], ["hosts"]]) {
      const t = world(argv, { env, load: async () => null });
      await run(t.w);
      expect(t.out() + t.err()).toContain("example.test");
      expect(t.out() + t.err()).not.toContain("tok3n");
    }
  });

  it("takes nothing to ask about", async () => {
    const t = world(["flake", "vik"]);
    expect(await run(t.w)).toBe(2);
    expect(t.err()).toContain("flake takes nothing to ask about");
  });
});
