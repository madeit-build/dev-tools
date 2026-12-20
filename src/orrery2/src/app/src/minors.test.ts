// Small truths the page owes a reader: an unreadable comparison is not a
// missing one, an uncommitted tree has no short revision, and a unit can be
// picked without a mouse.
import { describe, expect, it } from "vitest";
import { notesFor, revWord, unitUnderKey } from "./health";
import { readSnapshot } from "./useSnapshot";

const fact = {
  subject: "unit:vik/a.service",
  predicate: "is",
  object: "service",
  source: { kind: "declared", rev: "r" },
};
const file = (over: object = {}) =>
  JSON.stringify({
    rev: "r",
    dirty: false,
    flake: "x",
    at: "2026-12-20T01:00:00.000Z",
    facts: [fact],
    ...over,
  });
const read = (over: object = {}) => {
  const result = readSnapshot(file(over));
  if (result.state !== "ready") throw new Error("not ready");
  return result.snapshot;
};
const GOOD = {
  from: { rev: "abc", at: "2026-12-19T01:00:00.000Z" },
  rows: [],
  notes: [],
  compared: ["vik"],
};

describe("a comparison in the file", () => {
  it("is no problem when there is none, or when it reads", () => {
    expect(read().comparisonProblem).toBeNull();
    expect(read({ comparison: GOOD }).comparisonProblem).toBeNull();
    expect(read({ comparison: GOOD }).comparison).not.toBeNull();
  });

  it("is a problem, and not an absence, when it cannot be read", () => {
    const snapshot = read({ comparison: { ...GOOD, rows: [{ unit: 7 }] } });
    expect(snapshot.comparison).toBeNull();
    expect(snapshot.comparisonProblem).toMatch(/could not be read/);
  });
});

describe("the notes under the deploy lens", () => {
  const NONE = ["no comparison is loaded; export with --against <rev>"];

  it("say the comparison was unreadable instead of absent", () => {
    expect(notesFor(NONE, "deploy", "it could not be read")).toEqual([
      "it could not be read",
    ]);
  });

  it("are left alone otherwise", () => {
    expect(notesFor(NONE, "deploy", null)).toEqual(NONE);
    expect(notesFor(["x"], "runtime", "it could not be read")).toEqual(["x"]);
  });
});

describe("a revision in words", () => {
  it("is its first seven characters", () => {
    expect(revWord("69f71fba3a4e")).toBe("69f71fb");
  });

  it("is an uncommitted tree when no commit names it", () => {
    expect(revWord("dirty-0123456789abcdef")).toBe("an uncommitted tree");
  });
});

describe("picking a unit from the keyboard", () => {
  const on = (id: string | null) => ({
    closest: (selector: string) =>
      selector === ".react-flow__node" && id !== null
        ? { getAttribute: () => id }
        : null,
  });

  it("picks the focused unit on Enter or Space", () => {
    expect(unitUnderKey("Enter", on("unit:vik/a.service"))).toBe(
      "unit:vik/a.service",
    );
    expect(unitUnderKey(" ", on("unit:vik/a.service"))).toBe(
      "unit:vik/a.service",
    );
  });

  it("picks nothing on another key, or away from a unit", () => {
    expect(unitUnderKey("a", on("unit:vik/a.service"))).toBeNull();
    expect(unitUnderKey("Enter", on(null))).toBeNull();
    expect(unitUnderKey("Enter", null)).toBeNull();
  });
});
