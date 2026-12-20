// What a doctor or a person wrote goes through the same door as what Nix
// said: a secret loses its value, an escape cannot reach a terminal, and a
// time is a time. A security review found the first cut used a weaker door.
import { describe, expect, it } from "vitest";
import { sanitizeFact, unitId, type Fact } from "../facts";
import { readSink } from "./doctor";
import { noteLine, readNotes } from "./notes";

const AT = "2026-12-20T01:00:00.000Z";
const unit = unitId("vik", "a.service");
const line = (note: object) => JSON.stringify(note) + "\n";

describe("notes", () => {
  it("lose a secret's value on the way in and on the way out", () => {
    const written = noteLine(
      unit,
      "restart with --password hunter2 or DB_PASSWORD=hunter2",
      "matt",
      AT,
    );
    expect(written).not.toContain("hunter2");
    const [fact] = readNotes(
      line({
        about: unit,
        text: "use redis://:hunter2@db and Authorization: Bearer hunter2",
        by: "matt",
        at: AT,
      }),
    ).facts;
    expect(String(fact.object)).not.toContain("hunter2");
  });

  it("refuse an id that would print differently than it reads", () => {
    const odd = "unit:vik/a\u001b[2Jb.service";
    expect(readNotes(line({ about: odd, text: "x", by: "m", at: AT }))).toEqual(
      { facts: [], problems: ["line 1: about is not an id"] },
    );
    expect(() => noteLine(odd, "x", "m", AT)).toThrow(/not an id/);
    expect(
      readNotes(
        line({
          about: "unit:vik//nix/store/0123456789abcdfghijklmnpqrsvwxyz-x",
          text: "x",
          by: "m",
          at: AT,
        }),
      ).facts,
    ).toEqual([]);
  });

  it("hold a time to one spelling, and an author to clean text", () => {
    const [fact] = readNotes(
      line({
        about: unit,
        text: "x",
        by: "m\u001b[31m TOKEN=hunter2",
        at: "2026-12-20T01:00:00Z",
      }),
    ).facts;
    expect(fact.source).toEqual({
      kind: "noted",
      by: "m?[31m TOKEN=<redacted>",
      at: AT,
    });
    expect(
      JSON.parse(noteLine(unit, "x", "m", "Dec 20 2026 01:00:00 UTC")).at,
    ).toBe(AT);
    expect(() => noteLine(unit, "x", "m", "soon")).toThrow(/not a time/);
  });
});

describe("a doctor sink", () => {
  it("loses a secret's value in a label", () => {
    const read = readSink(
      "db\tconnects with PGPASSWORD=hunter2\tok\n",
      "vik",
      AT,
    );
    expect(JSON.stringify(read.facts)).not.toContain("hunter2");
  });

  it("holds its time to one spelling and refuses one that is not a time", () => {
    expect(
      readSink("a\tb\tok\n", "vik", "2026-12-20T01:00:00Z").facts[0]?.source,
    ).toEqual({ kind: "observed", by: "doctor", at: AT });
    expect(() => readSink("a\tb\tok\n", "vik", "\u001b[2J")).toThrow(
      /not a time/,
    );
  });
});

describe("the sanitizer", () => {
  it("cleans who observed or noted a fact", () => {
    const fact: Fact = {
      subject: unit,
      predicate: "note",
      object: "x",
      source: { kind: "noted", by: "m\u001b[31m", at: AT },
    };
    expect(sanitizeFact(fact).source).toEqual({
      kind: "noted",
      by: "m?[31m",
      at: AT,
    });
  });
});
