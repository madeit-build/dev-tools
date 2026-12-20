import { describe, expect, it } from "vitest";
import type { MapNode } from "@orrery/query";
import { seenAgo, wordsOn } from "./health";

const node = (over: Partial<MapNode>): MapNode => ({
  id: "unit:vik/a.service",
  label: "a.service",
  kind: "service",
  defined: true,
  detail: "does a",
  ...over,
});
const failing = {
  status: "fail",
  inferred: true,
  at: "2026-12-20T01:00:00.000Z",
  checks: 2,
} as const;

describe("the words on a unit", () => {
  it("keep its health when it also has a part in the selection's story", () => {
    expect(wordsOn(node({ health: failing }), "it needs this")).toBe(
      "it needs this · fail · 2 checks, matched by name",
    );
    expect(wordsOn(node({ health: failing }), null)).toBe(
      "fail · 2 checks, matched by name",
    );
  });

  it("fall back to what it is, and never hide that it is undefined", () => {
    expect(wordsOn(node({}), null)).toBe("does a");
    expect(wordsOn(node({ detail: null }), null)).toBe("service");
    expect(wordsOn(node({ defined: false }), "stops with it")).toBe(
      "stops with it; not defined in this flake",
    );
  });
});

describe("a doctor run with rows it could not read", () => {
  it("says so beside its age", () => {
    const now = Date.parse("2026-12-20T04:00:00.000Z");
    expect(
      seenAgo(
        {
          kind: "health",
          host: "vik",
          at: "2026-12-20T01:00:00.000Z",
          complete: true,
          unread: 2,
        },
        now,
      ),
    ).toBe("doctor on vik seen 3 h ago, with 2 rows it could not read");
  });
});
