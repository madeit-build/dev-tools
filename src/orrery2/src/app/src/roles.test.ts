import { describe, expect, it } from "vitest";
import { unitId, type Fact, type Predicate } from "@orrery/facts";
import { view } from "@orrery/query";
import { rolesAround } from "./roles";

const src = { kind: "declared", rev: "r" } as const;
const u = (name: string) => unitId("vik", name);
const rel = (from: string, predicate: Predicate, to: string): Fact => ({
  subject: from,
  predicate,
  object: to,
  source: src,
});
// a requires b requires c; d only wants b.
const v = view([
  rel(u("a.service"), "requires", u("b.service")),
  rel(u("b.service"), "requires", u("c.service")),
  rel(u("d.service"), "wants", u("b.service")),
]);

describe("what a selection means for everything else on the map", () => {
  it("marks what would stop with it and what it stops with, and nothing else", () => {
    expect(Object.fromEntries(rolesAround(v, u("b.service")))).toEqual({
      [u("b.service")]: "selected",
      [u("a.service")]: "stops",
      [u("c.service")]: "needed",
    });
  });

  it("marks nothing when nothing is selected", () => {
    expect(rolesAround(v, null).size).toBe(0);
  });
});
