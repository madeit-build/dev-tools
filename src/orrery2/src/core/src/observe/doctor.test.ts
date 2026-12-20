import { describe, expect, it } from "vitest";
import { checkFact, checkId, hostId } from "../facts";
import { readSink } from "./doctor";

const AT = "2026-12-20T01:00:00.000Z";
const DONE = "__complete__\t__complete__\tok";
const seen = { kind: "observed", by: "doctor", at: AT };
const sink = (...rows: string[]) => rows.join("\n") + "\n";
const health = (text: string) =>
  readSink(text, "vik", AT).facts.filter((fact) => fact.predicate === "health")
                           .map((fact) => [fact.subject, fact.object]);

describe("a doctor sink", () => {
  it("becomes a health fact per check, each saying who saw it and when", () => {
    const read = readSink(
      sink(
        "postgres\tpostgresql.service is active\tok",
        "bus\tbus-drain lag\tfail",
        DONE,
      ),
      "vik",
      AT,
    );
    const check = checkId("vik", "bus", "bus-drain lag");
    expect(read.problems).toEqual([]);
    expect(read.facts).toContainEqual({
      subject: check,
      predicate: "health",
      object: "fail",
      source: seen,
    });
    expect(read.facts).toContainEqual({
      subject: check,
      predicate: "is",
      object: "check",
      source: seen,
    });
    expect(read.facts).toContainEqual({
      subject: check,
      predicate: "on",
      object: hostId("vik"),
      source: seen,
    });
    expect(read.facts.map(checkFact).filter(Boolean)).toEqual([]);
    expect(health(sink("a\tb\twarn", DONE))).toEqual([
      [checkId("vik", "a", "b"), "warn"],
    ]);
  });

  it("never reads a run that did not finish as a clean one", () => {
    const read = readSink(sink("a\tb\tok"), "vik", AT);
    expect(read.facts).toContainEqual({
      subject: hostId("vik"),
      predicate: "skipped",
      object: "doctor: the run did not finish",
      source: seen,
    });
    expect(
      readSink(sink("a\tb\tok", DONE), "vik", AT).facts.some(
        (fact) => fact.predicate === "skipped",
      ),
    ).toBe(false);
    expect(
      readSink("", "vik", AT).facts.some(
        (fact) => fact.predicate === "skipped",
      ),
    ).toBe(true);
  });

  it("refuses a row it cannot read, by line, and keeps the rest", () => {
    const read = readSink(
      sink("a\tb", "c\td\tpurple", "e\tf\tok", "\tg\tok", DONE),
      "vik",
      AT,
    );
    expect(read.problems).toEqual([
      "line 1: not three tab separated fields",
      "line 2: status is not ok, warn or fail",
      "line 4: not three tab separated fields",
    ]);
    expect(health(sink("a\tb", "e\tf\tok", DONE))).toEqual([
      [checkId("vik", "e", "f"), "ok"],
    ]);
  });

  it("keeps the later of two rows for one check, and says there were two", () => {
    const read = readSink(sink("a\tb\tok", "a\tb\tfail", DONE), "vik", AT);
    expect(read.problems).toEqual([
      "line 2: a/b is reported twice; the later row is kept",
    ]);
    expect(health(sink("a\tb\tok", "a\tb\tfail", DONE))).toEqual([
      [checkId("vik", "a", "b"), "fail"],
    ]);
  });

  it("holds odd labels: a slash stays, a control character and a store path do not", () => {
    expect(health(sink("certs\texpiry of a/b.pem\tok", DONE))).toEqual([
      ["check:vik/certs/expiry of a/b.pem", "ok"],
    ]);
    const [[odd]] = health(
      sink(
        "a\tbell\u001b[31m /nix/store/0123456789abcdfghijklmnpqrsvwxyz-x/bin/y\tok",
        DONE,
      ),
    );
    expect(odd).not.toMatch(/\u001b|0123456789abcdfghijklmnpqrsvwxyz/);
  });
});
