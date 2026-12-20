// People name a revision by its first seven characters.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../extract/extract";
import { loadSnapshot, saveSnapshot } from "./store";

const snap = (rev: string): Snapshot => ({
  rev,
  dirty: false,
  flake: "x",
  at: "2026-12-20T01:00:00.000Z",
  facts: [],
});

describe("loading a snapshot by a short revision", () => {
  it("finds the one snapshot it begins, and the full name still works", async () => {
    const dir = mkdtempSync(join(tmpdir(), "orrery2-short-"));
    await saveSnapshot(dir, snap("abc1234def5678"));
    await saveSnapshot(dir, snap("fff0000aaa1111"));
    expect((await loadSnapshot(dir, "abc1234"))?.rev).toBe("abc1234def5678");
    expect((await loadSnapshot(dir, "abc1234def5678"))?.rev).toBe(
      "abc1234def5678",
    );
    expect(await loadSnapshot(dir, "0000000")).toBeNull();
  });

  it("refuses a prefix two snapshots share, or one too short to mean anything", async () => {
    const dir = mkdtempSync(join(tmpdir(), "orrery2-short-"));
    await saveSnapshot(dir, snap("abc1234def5678"));
    await saveSnapshot(dir, snap("abc1234fff0000"));
    await expect(loadSnapshot(dir, "abc1234")).rejects.toThrow(
      "abc1234 begins 2 snapshots: abc1234def56, abc1234fff00. Give more of it.",
    );
    expect(await loadSnapshot(dir, "abc")).toBeNull();
    expect(await loadSnapshot(dir, "")).toBeNull();
  });
});
