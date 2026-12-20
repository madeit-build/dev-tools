// snapshot.json is a file somebody else may have written, cut short or edited.
import { describe, expect, it } from "vitest";
import { readSnapshot } from "./useSnapshot";

const fact = {
  subject: "unit:vik/a.service",
  predicate: "is",
  object: "service",
  source: { kind: "declared", rev: "r" },
};
const whole = (over: object = {}) =>
  JSON.stringify({
    rev: "r",
    dirty: false,
    flake: "x",
    at: "2026-12-20T01:00:00.000Z",
    facts: [fact],
    ...over,
  });

describe("reading snapshot.json", () => {
  it("accepts a snapshot whose every fact the vocabulary holds", () => {
    expect(readSnapshot(whole())).toMatchObject({ state: "ready" });
  });

  it("says what to run when it is given a page and not a snapshot", () => {
    expect(readSnapshot("<!doctype html><html></html>")).toEqual({
      state: "missing",
    });
  });

  it("refuses, with the reason, anything that would crash the map later", () => {
    const why = (text: string) => {
      const read = readSnapshot(text);
      return read.state === "unreadable" ? read.why : read.state;
    };
    expect(why("{not json")).toMatch(/not JSON/);
    expect(why(whole({ facts: [null] }))).toBe("fact 1 is not a fact");
    expect(
      why(whole({ facts: [{ ...fact, predicate: "requires", object: 3 }] })),
    ).toMatch(/^fact 1: requires .* owes an id/);
    expect(why(whole({ facts: [{ ...fact, subject: "nope" }] }))).toMatch(
      /^fact 1: subject is not an id/,
    );
    expect(why(whole({ at: undefined }))).toBe(
      "it does not say when it was taken",
    );
    expect(why(whole({ rev: 7 }))).toBe("it has no revision");
    expect(why(whole({ facts: "many" }))).toBe("it has no facts");
  });
});
