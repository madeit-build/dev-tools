// What a fresh review found the queries leaving unsaid.
import { describe, expect, it } from "vitest";
import { hostId, moduleId, unitId, type Fact, type Predicate } from "../facts";
import { resolve, stops, view, where } from "./index";

const src = { kind: "declared", rev: "r" } as const;
const u = (name: string) => unitId("vik", name);
const rel = (from: string, predicate: Predicate, to: string): Fact => ({
  subject: from,
  predicate,
  object: to,
  source: src,
});
const is = (id: string, kind: string): Fact => ({
  subject: id,
  predicate: "is",
  object: kind,
  source: src,
});
const skipped = (what: string): Fact => ({
  subject: hostId("vik"),
  predicate: "skipped",
  object: what,
  source: src,
});

describe("stops", () => {
  it("follows requisite, which carries a stop just as requires does", () => {
    const facts = [rel(u("job.service"), "requisite", u("schema.service"))];
    expect(stops(view(facts), u("schema.service")).rows).toEqual([
      {
        unit: u("job.service"),
        via: "requisite",
        through: u("schema.service"),
      },
    ]);
  });

  it("names a unit that would stop and that nothing in the flake defines", () => {
    const facts = [
      is(u("c.service"), "service"),
      rel(u("ghost.service"), "requires", u("c.service")),
    ];
    expect(stops(view(facts), u("c.service")).notes).toEqual([
      "named as depending on these but not defined in this flake: ghost.service",
    ]);
  });

  it("says so when the rule that reads dependencies was skipped on that host", () => {
    expect(
      stops(
        view([is(u("c.service"), "service"), skipped("units: eval-error")]),
        u("c.service"),
      ).notes,
    ).toEqual([
      "the units rule was skipped on vik (units: eval-error), so this answer may be missing dependencies",
    ]);
  });
});

describe("where", () => {
  it("says the rule was skipped, and does not blame a package, when provenance never ran on that host", () => {
    expect(
      where(
        view([
          is(u("a.service"), "service"),
          skipped("provenance: eval-error"),
        ]),
        u("a.service"),
      ).notes,
    ).toEqual([
      "the provenance rule was skipped on vik (provenance: eval-error), so where a.service is declared is unknown",
    ]);
  });
});

describe("resolve", () => {
  it("finds a module by its path, slashes and all", () => {
    const v = view([
      rel(u("night.service"), "declared-in", moduleId("nix/nixos/night.nix")),
    ]);
    expect(resolve(v, "nix/nixos/night.nix")).toEqual([
      moduleId("nix/nixos/night.nix"),
    ]);
  });
});
