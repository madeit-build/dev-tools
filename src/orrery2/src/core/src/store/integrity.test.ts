// What a fresh review found a snapshot on disk could do to a query.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
const snapshot = (facts: Fact[] = [fact]): Snapshot => ({
  rev: "r1",
  dirty: false,
  flake: "~/fleet",
  at: "2026-12-20T01:00:00.000Z",
  facts,
});
const scratch = (): string => mkdtempSync(join(tmpdir(), "orrery2-integrity-"));

describe("a snapshot on disk", () => {
  it("is skipped, and named, when it cannot be read and the newest was asked for", async () => {
    const dir = scratch();
    await saveSnapshot(dir, snapshot());
    writeFileSync(join(dir, "junk.jsonl"), "not a snapshot\n");
    const warned: string[] = [];
    expect(
      (
        await loadSnapshot(dir, undefined, (line) => {
          warned.push(line);
        })
      )?.rev,
    ).toBe("r1");
    expect(warned.length).toBe(1);
    expect(warned[0]).toMatch(/junk\.jsonl.*line 1/);
  });

  it("is refused when it holds fewer facts than its header promised", async () => {
    const dir = scratch();
    const path = await saveSnapshot(
      dir,
      snapshot([fact, { ...fact, predicate: "description", object: "x" }]),
    );
    writeFileSync(
      path,
      readFileSync(path, "utf8").trimEnd().split("\n").slice(0, 2).join("\n")
        + "\n",
    );
    await expect(loadSnapshot(dir, "r1")).rejects.toThrow(
      /holds 1 facts and its header says 2/,
    );
  });

  it("is written whole or not at all, leaving nothing half-written beside it", async () => {
    const dir = scratch();
    await saveSnapshot(dir, snapshot());
    expect(readdirSync(dir)).toEqual(["r1.jsonl"]);
  });
});

describe("the state directory", () => {
  it("is never guessed: with no absolute base it refuses, and never lands in the current directory", () => {
    expect(() => stateDir({}, "/a")).toThrow(/HOME or XDG_STATE_HOME/);
    expect(() =>
      stateDir({ HOME: "/h", XDG_STATE_HOME: "relative" }, "/a"),
    ).toThrow(/absolute/);
    expect(stateDir({ HOME: "/h", XDG_STATE_HOME: "" }, "/a")).toMatch(
      /^\/h\/\.local\/state\/orrery\//,
    );
  });
});
