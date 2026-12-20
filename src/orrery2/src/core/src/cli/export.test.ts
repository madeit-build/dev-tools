// `orrery2 export` hands the map one file to read.
import { describe, expect, it } from "vitest";
import { unitId } from "../facts";
import type { Snapshot } from "../extract/extract";
import { parseArgs, run, type World } from "./cli";

const SNAPSHOT: Snapshot = {
  rev: "abc1234def",
  dirty: false,
  flake: "~/fleet/nix",
  at: "2026-12-20T01:00:00.000Z",
  facts: [
    {
      subject: unitId("vik", "a.service"),
      predicate: "is",
      object: "service",
      source: { kind: "declared", rev: "abc1234def" },
    },
  ],
};

function world(argv: string[], over: Partial<World> = {}) {
  const out: string[] = [],
    err: string[] = [];
  const written: Record<string, string> = {};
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
    save: async () => "/state/x.jsonl",
    write: async (path, text) => {
      written[path] = text;
    },
    read: async () => null,
    append: async () => {},
    env: {},
    user: () => "tester",
    ...over,
  };
  return { w, out: () => out.join(""), err: () => err.join(""), written };
}

describe("orrery2 export", () => {
  it("writes the newest snapshot as snapshot.json in the directory it is given", async () => {
    const t = world(["export", "../nix", "--out", "app/public"]);
    expect(await run(t.w)).toBe(0);
    expect(Object.keys(t.written)).toEqual(["app/public/snapshot.json"]);
    expect(JSON.parse(t.written["app/public/snapshot.json"]!)).toEqual({
      ...SNAPSHOT,
      layers: [],
    });
    expect(t.out()).toBe(
      "wrote app/public/snapshot.json: snapshot abc1234, 1 facts, 10 minutes old\n",
    );
  });

  it("says how to take a snapshot when there is none, and writes nothing", async () => {
    const t = world(["export", "../nix", "--out", "x"], {
      load: async () => null,
    });
    expect(await run(t.w)).toBe(1);
    expect(t.written).toEqual({});
    expect(t.err()).toBe(
      "no snapshot for ../nix yet. Take one with: orrery2 snapshot ../nix\n",
    );
  });

  it("needs to be told where to write", () => {
    expect(parseArgs(["export", "../nix"])).toBe(
      "export needs --out <directory>",
    );
  });
});
