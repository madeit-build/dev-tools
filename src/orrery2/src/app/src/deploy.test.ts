import { describe, expect, it } from "vitest";
import type { MapNode } from "@orrery/query";
import { changeWord, wordsOn } from "./health";
import { parseHash, toHash } from "./route";
import { readSnapshot } from "./useSnapshot";

const AT = "2026-12-20T01:00:00.000Z";
const node = (over: Partial<MapNode>): MapNode => ({
  id: "unit:vik/a.service",
  label: "a.service",
  kind: "service",
  defined: true,
  detail: "does a",
  ...over,
});

describe("what a switch does to a unit, in words", () => {
  it("says the effect, and for a unit that goes with another, with what and whether it comes back", () => {
    expect(
      changeWord({
        effect: "stops, then starts",
        changed: true,
        through: null,
        comesBack: null,
      }),
    ).toBe("stops, then starts");
    expect(
      changeWord({
        effect: "stops with it",
        changed: false,
        through: "unit:vik/schema.service",
        comesBack: false,
      }),
    ).toBe("stops with schema.service; nothing starts it again");
    expect(
      changeWord({
        effect: "stops with it",
        changed: false,
        through: "unit:vik/schema.service",
        comesBack: true,
      }),
    ).toBe("stops with schema.service; still wanted, so it starts again");
    expect(
      changeWord({
        effect: "restarts with it",
        changed: false,
        through: "unit:vik/a.service",
        comesBack: true,
      }),
    ).toBe("restarts with a.service");
    expect(
      changeWord({
        effect: "is new",
        changed: true,
        through: null,
        comesBack: false,
      }),
    ).toBe("is new; nothing starts it at the switch");
    expect(
      changeWord({
        effect: "is new",
        changed: true,
        through: null,
        comesBack: true,
      }),
    ).toBe("is new, and starts");
    expect(changeWord(null)).toBe("not touched");
    expect(changeWord(undefined)).toBeNull();
  });

  it("is what a unit says under the deploy lens", () => {
    expect(
      wordsOn(
        node({
          change: {
            effect: "reloads",
            changed: true,
            through: null,
            comesBack: null,
          },
        }),
        null,
      ),
    ).toBe("reloads");
    expect(wordsOn(node({ change: null }), null)).toBe("not touched");
  });
});

describe("the deploy lens in a link", () => {
  it("round trips", () => {
    expect(toHash(parseHash("#/vik?lens=deploy"))).toBe("#/vik?lens=deploy");
  });
});

describe("a comparison in snapshot.json", () => {
  const fact = {
    subject: "unit:vik/a.service",
    predicate: "is",
    object: "service",
    source: { kind: "declared", rev: "r" },
  };
  const row = {
    unit: "unit:vik/a.service",
    changed: true,
    effect: "reloads",
    via: null,
    through: null,
    comesBack: null,
  };
  const read = (comparison: unknown) => {
    const got = readSnapshot(
      JSON.stringify({
        rev: "r",
        dirty: false,
        flake: "x",
        at: AT,
        facts: [fact],
        comparison,
      }),
    );
    return got.state === "ready" ? got.snapshot.comparison : got.state;
  };

  it("is kept when it is one, and an older file has none", () => {
    expect(
      read({
        from: { rev: "abc", dirty: false, at: AT },
        rows: [row],
        notes: ["n"],
        compared: ["vik"],
      }),
    ).toEqual({
      from: { rev: "abc", at: AT },
      rows: [row],
      notes: ["n"],
      compared: ["vik"],
    });
    // Without the hosts it looked at, "untouched" cannot be told from "not compared".
    expect(
      read({ from: { rev: "abc", at: AT }, rows: [row], notes: [] }),
    ).toBeNull();
    expect(
      read({
        from: { rev: "abc", at: AT },
        rows: [row],
        notes: [],
        compared: [3],
      }),
    ).toBeNull();
    expect(read(undefined)).toBeNull();
  });

  it("is dropped whole when any of it is not what it should be", () => {
    expect(
      read({
        from: { rev: "abc", at: AT },
        rows: [{ ...row, unit: "nope" }],
        notes: [],
        compared: [],
      }),
    ).toBeNull();
    expect(
      read({
        from: { rev: "abc", at: AT },
        rows: [{ ...row, effect: "explodes" }],
        notes: [],
        compared: [],
      }),
    ).toBeNull();
    expect(
      read({ from: { rev: 3, at: AT }, rows: [], notes: [], compared: [] }),
    ).toBeNull();
    expect(
      read({
        from: { rev: "abc", at: AT },
        rows: [{ ...row, through: "nope" }],
        notes: [],
        compared: [],
      }),
    ).toBeNull();
    expect(read("yes")).toBeNull();
  });
});
