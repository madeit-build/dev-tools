import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { unitId, type Fact } from "../facts";
import type { Snapshot } from "../extract/extract";
import { loadSnapshot, saveSnapshot, stateDir } from "./store";

const fact: Fact = {
  subject: unitId("vik", "a.service"),
  predicate: "is",
  object: "service",
  source: { kind: "declared", rev: "r1" },
};
const snapshot = (rev: string, at: string): Snapshot => ({
  rev,
  dirty: false,
  flake: "~/fleet/nix",
  at,
  facts: [{ ...fact, source: { kind: "declared", rev } }],
});
const scratch = (): string => mkdtempSync(join(tmpdir(), "orrery2-store-"));

describe("the store", () => {
  it("writes a snapshot as one header line and one line per fact, and reads it back whole", async () => {
    const dir = scratch();
    const path = await saveSnapshot(
      dir,
      snapshot("r1", "2026-12-20T01:00:00.000Z"),
    );
    const lines = readFileSync(path, "utf8").trimEnd().split("\n");
    expect(lines.length).toBe(2);
    expect(JSON.parse(lines[0]!)).toEqual({
      orrery: 1,
      rev: "r1",
      dirty: false,
      flake: "~/fleet/nix",
      at: "2026-12-20T01:00:00.000Z",
      facts: 1,
    });
    expect(await loadSnapshot(dir, "r1")).toEqual(
      snapshot("r1", "2026-12-20T01:00:00.000Z"),
    );
  });

  it("gives the newest snapshot when no revision is named, and nothing when there is none", async () => {
    const dir = scratch();
    expect(await loadSnapshot(dir)).toBeNull();
    await saveSnapshot(dir, snapshot("r2", "2026-12-20T03:00:00.000Z"));
    await saveSnapshot(dir, snapshot("r1", "2026-12-20T01:00:00.000Z"));
    expect((await loadSnapshot(dir))?.rev).toBe("r2");
    expect(await loadSnapshot(dir, "nope")).toBeNull();
  });

  it("refuses a file that is not a snapshot, saying which file", async () => {
    const dir = scratch();
    const path = await saveSnapshot(
      dir,
      snapshot("r1", "2026-12-20T01:00:00.000Z"),
    );
    const { writeFileSync } = await import("node:fs");
    writeFileSync(
      path,
      '{"orrery":1,"rev":"r1","dirty":false,"flake":"x","at":"t","facts":1}\n{"subject":"nope"}\n',
    );
    await expect(loadSnapshot(dir, "r1")).rejects.toThrow(/r1\.jsonl.*line 2/);
  });

  it("keeps snapshots under the user's state directory, keyed by the flake and never inside it", () => {
    const home = stateDir(
      { HOME: "/home/someone" },
      "/home/someone/code/fleet/nix",
    );
    expect(home).toMatch(
      /^\/home\/someone\/\.local\/state\/orrery\/[0-9a-f]{16}$/,
    );
    expect(home.startsWith("/home/someone/code/fleet")).toBe(false);
    expect(stateDir({ HOME: "/h", XDG_STATE_HOME: "/state" }, "/a")).toMatch(
      /^\/state\/orrery\/[0-9a-f]{16}$/,
    );
    expect(stateDir({ HOME: "/h" }, "/a")).not.toBe(
      stateDir({ HOME: "/h" }, "/b"),
    );
  });

  it("takes a flake named by its flake.nix as the directory that holds it", () => {
    const env = { HOME: "/h" };
    const directory = stateDir(env, "/fleet/nix");
    expect(stateDir(env, "/fleet/nix/flake.nix")).toBe(directory);
    expect(stateDir(env, "/fleet/nix/flake.nix#vik")).toBe(directory);
    expect(stateDir(env, "path:/fleet/nix/flake.nix")).toBe(directory);
    expect(stateDir(env, "git+file:///fleet?dir=nix/flake.nix")).toBe(
      directory,
    );
    // Only the file of that name: a directory that merely ends the same way
    // is its own flake.
    expect(stateDir(env, "/fleet/my-flake.nix")).not.toBe(
      stateDir(env, "/fleet"),
    );
  });
});
