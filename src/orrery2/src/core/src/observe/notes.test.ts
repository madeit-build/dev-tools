import { describe, expect, it } from "vitest";
import { unitId } from "../facts";
import { noteLine, readNotes } from "./notes";

const AT = "2026-12-20T01:00:00.000Z";
const caretaker = unitId("vik", "side-quest-caretaker.service");

describe("the notes file", () => {
  it("round trips a note as a fact a person wrote", () => {
    const line = noteLine(
      caretaker,
      "killed mid-run by a deploy on 12-19",
      "matt",
      AT,
    );
    expect(line.endsWith("\n")).toBe(true);
    expect(readNotes(line + noteLine(caretaker, "second", "matt", AT))).toEqual(
      {
        problems: [],
        facts: [
          {
            subject: caretaker,
            predicate: "note",
            object: "killed mid-run by a deploy on 12-19",
            source: { kind: "noted", by: "matt", at: AT },
          },
          {
            subject: caretaker,
            predicate: "note",
            object: "second",
            source: { kind: "noted", by: "matt", at: AT },
          },
        ],
      },
    );
  });

  it("reports a line that is not a note, by number, and keeps the rest", () => {
    const read = readNotes(
      [
        "{not json",
        JSON.stringify({ about: "nope", text: "x", by: "m", at: AT }),
        JSON.stringify({ about: caretaker, text: "", by: "m", at: AT }),
        JSON.stringify({ about: caretaker, text: "x", by: "m", at: "soon" }),
        "",
        noteLine(caretaker, "kept", "matt", AT).trim(),
      ].join("\n"),
    );
    expect(read.problems).toEqual([
      "line 1: not JSON",
      "line 2: about is not an id",
      "line 3: no text",
      "line 4: at is not a time",
    ]);
    expect(read.facts.map((fact) => fact.object)).toEqual(["kept"]);
  });

  it("cleans what a person pasted in", () => {
    const [fact] = readNotes(
      noteLine(
        caretaker,
        "see /nix/store/0123456789abcdfghijklmnpqrsvwxyz-x/bin/y \u001b[31mnow",
        "matt",
        AT,
      ),
    ).facts;
    expect(String(fact.object)).not.toMatch(
      /\u001b|0123456789abcdfghijklmnpqrsvwxyz/,
    );
  });

  it("refuses to write a note with no text or about nothing", () => {
    expect(() => noteLine(caretaker, "  ", "matt", AT)).toThrow(/no text/);
    expect(() => noteLine("nope", "x", "matt", AT)).toThrow(/not an id/);
  });
});
