import { describe, expect, it } from "vitest";
import { healthWord, seenAgo } from "./health";
import { parseHash, toHash } from "./route";
import { readSnapshot } from "./useSnapshot";

const AT = "2026-12-20T01:00:00.000Z";

describe("a unit's health, in words", () => {
  it("says the status, how many checks, and that the link is a guess", () => {
    expect(
      healthWord({ status: "fail", inferred: true, at: AT, checks: 2 }),
    ).toBe("fail · 2 checks, matched by name");
    expect(
      healthWord({ status: "ok", inferred: false, at: AT, checks: 1 }),
    ).toBe("ok · 1 check");
  });

  it("says unknown, never fine, when no check is about a unit", () => {
    expect(healthWord(null)).toBe("no check is about this");
    expect(healthWord(undefined)).toBeNull();
  });

  it("says how long ago a doctor looked", () => {
    const now = Date.parse("2026-12-20T04:00:00.000Z");
    expect(
      seenAgo(
        { kind: "health", host: "vik", at: AT, complete: true, unread: 0 },
        now,
      ),
    ).toBe("doctor on vik seen 3 h ago");
    expect(
      seenAgo(
        { kind: "health", host: "vik", at: AT, complete: false, unread: 0 },
        now,
      ),
    ).toBe("doctor on vik seen 3 h ago, in a run that did not finish");
  });
});

describe("the health lens in a link", () => {
  it("round trips", () => {
    const route = parseHash("#/vik?lens=health");
    expect(route.lens).toBe("health");
    expect(toHash(route)).toBe("#/vik?lens=health");
  });
});

describe("layers in snapshot.json", () => {
  const fact = {
    subject: "unit:vik/a.service",
    predicate: "is",
    object: "service",
    source: { kind: "declared", rev: "r" },
  };
  const file = (over: object) =>
    JSON.stringify({
      rev: "r",
      dirty: false,
      flake: "x",
      at: AT,
      facts: [fact],
      ...over,
    });
  const layersOf = (over: object) => {
    const read = readSnapshot(file(over));
    return read.state === "ready" ? read.snapshot.layers : read.state;
  };

  it("are kept when they are layers, and an older file has none", () => {
    expect(
      layersOf({
        layers: [
          { kind: "health", host: "vik", at: AT, complete: true, unread: 0 },
          { kind: "notes", count: 2 },
        ],
      }),
    ).toEqual([
      { kind: "health", host: "vik", at: AT, complete: true, unread: 0 },
      { kind: "notes", count: 2 },
    ]);
    expect(layersOf({})).toEqual([]);
  });

  it("are dropped when they are anything else, since their text is printed", () => {
    expect(
      layersOf({
        layers: [
          { kind: "health", host: 3, at: AT },
          {
            kind: "health",
            host: "vik",
            at: "soon",
            complete: true,
            unread: 0,
          },
          null,
          "x",
          { kind: "odd" },
        ],
      }),
    ).toEqual([]);
    expect(layersOf({ layers: "many" })).toEqual([]);
  });
});
