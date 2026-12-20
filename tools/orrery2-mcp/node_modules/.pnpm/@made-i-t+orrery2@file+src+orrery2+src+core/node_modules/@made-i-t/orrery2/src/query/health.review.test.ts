// Findings from a fresh review of milestone 3.
import { describe, expect, it } from "vitest";
import { hostId, unitId, type Fact, type Predicate } from "../facts";
import { inferChecks, readSink } from "../observe";
import { dark, mapOf, view, whyRed } from "./index";

const AT = "2026-12-20T01:00:00.000Z";
const DONE = "__complete__\t__complete__\tok";
const src = { kind: "declared", rev: "r1" } as const;
const u = (name: string) => unitId("vik", `${name}.service`);
const unit = (name: string, needs: string[] = []): Fact[] => [
  { subject: u(name), predicate: "is", object: "service", source: src },
  { subject: u(name), predicate: "on", object: hostId("vik"), source: src },
  { subject: u(name), predicate: "lifecycle", object: "running", source: src },
  ...needs.map((need): Fact => ({
    subject: u(name),
    predicate: "requires" as Predicate,
    object: u(need),
    source: src,
  })),
];
const DECLARED: Fact[] = [
  { subject: hostId("vik"), predicate: "is", object: "host", source: src },
  ...unit("postgresql"),
  ...unit("alpha", ["postgresql"]),
  ...unit("bravo", ["postgresql"]),
  ...unit("charlie", ["postgresql"]),
  ...unit("caddy"),
];
const withSink = (text: string) => {
  const seen = readSink(text, "vik", AT).facts;
  return view([
    ...DECLARED,
    ...seen,
    ...inferChecks(view(DECLARED), seen, "r1"),
  ]);
};

describe("a sink row that could not be read", () => {
  const v = withSink(
    `web\tcaddy is active\tFAIL\nweb\tcaddy cert\tok\n${DONE}\n`,
  );

  it("is said by every answer that uses the run, not only on stderr", () => {
    expect(whyRed(v, "vik").notes).toEqual([
      "nothing is failing or warning on vik in this run",
      "incomplete: doctor: 1 row could not be read",
    ]);
    expect(
      mapOf(v, { kind: "host", host: "vik" }, "health", {
        jobs: false,
        targets: false,
        ordering: false,
        quiet: false,
      }).notes,
    ).toContain("incomplete: doctor: 1 row could not be read");
  });

  it("is counted, and a run can be unfinished and have unread rows at once", () => {
    const read = readSink("a\tb\na\tc\tpurple\n", "vik", AT);
    expect([read.complete, read.unread]).toEqual([false, 2]);
    expect(
      read.facts.filter((fact) => fact.predicate === "skipped")
                .map((fact) => fact.object),
    ).toEqual([
      "doctor: the run did not finish",
      "doctor: 2 rows could not be read",
    ]);
    expect(readSink(`a\tb\tok\n${DONE}\n`, "vik", AT)).toMatchObject({
      complete: true,
      unread: 0,
    });
  });
});

describe("why-red, when the shared dependency is itself failing", () => {
  it("groups under it, whatever a passing check on another dependent says", () => {
    const answer = whyRed(
      withSink(
        [
          "db\tpostgresql accepts connections\tfail",
          "app\talpha is active\tfail",
          "app\tbravo is active\tfail",
          "app\tcharlie config parses\tok",
          DONE,
        ].join("\n") + "\n",
      ),
      "vik",
    );
    expect(
      answer.rows.map((row) => [
        row.shared,
        row.sharedStatus,
        row.checks.length,
      ]),
    ).toEqual([[u("postgresql"), "fail", 3]]);
  });
});

describe("a run with nothing in it, and no run at all", () => {
  it("is told apart by why-red", () => {
    expect(whyRed(withSink(`${DONE}\n`), "vik").notes).toEqual([
      "the doctor run loaded for vik holds no checks",
    ]);
    expect(whyRed(withSink(""), "vik").notes).toEqual([
      "the doctor run loaded for vik holds no checks",
      "incomplete: doctor: the run did not finish",
    ]);
  });

  it("makes dark say that every unit reads as unwatched for want of a run", () => {
    expect(dark(view(DECLARED), "vik").notes).toEqual([
      "no doctor run for vik is loaded, so no unit here has a check about it",
    ]);
    expect(
      dark(withSink(`web\tcaddy is active\tok\n${DONE}\n`), "vik").notes,
    ).toEqual([]);
  });
});
