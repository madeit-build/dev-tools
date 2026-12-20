// The ask box suggests a question about the fleet that is loaded, not ours.
import { describe, expect, it } from "vitest";
import { view } from "@orrery/query";
import type { Fact } from "@orrery/facts";
import { ask, example } from "./ask";

const source = { kind: "declared", rev: "r" } as const;
const unit = (name: string): Fact[] => [
  { subject: `unit:hera/${name}`, predicate: "is", object: "service", source },
  {
    subject: `unit:hera/${name}`,
    predicate: "on",
    object: "host:hera",
    source,
  },
];
const needs = (from: string, to: string): Fact => ({
  subject: `unit:hera/${from}`,
  predicate: "requires",
  object: `unit:hera/${to}`,
  source,
});

describe("the example in the ask box", () => {
  const v = view([
    ...unit("db.service"),
    ...unit("api.service"),
    ...unit("web.service"),
    ...unit("lone.service"),
    needs("api.service", "db.service"),
    needs("web.service", "db.service"),
    needs("web.service", "api.service"),
  ]);

  it("asks what stops with the unit most others require", () => {
    expect(example(v)).toBe("stops hera/db");
  });

  it("is a question the box can answer", () => {
    expect(ask(v, example(v))).toMatchObject({ ok: true, query: "stops" });
  });

  it("names any unit when nothing requires anything", () => {
    expect(example(view(unit("lone.service")))).toBe("stops hera/lone");
  });

  it("says the shape of a question when no unit is loaded", () => {
    expect(example(view([]))).toBe("stops <host>/<unit>");
  });
});
