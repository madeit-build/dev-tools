import { describe, expect, it } from "vitest";
import { checkId, hostId, unitId, type Fact } from "../facts";
import { view } from "../query";
import { inferChecks } from "./about";
import { readSink } from "./doctor";

const src = { kind: "declared", rev: "r1" } as const;
const unit = (name: string, kind: string, host = "vik"): Fact[] => [
  { subject: unitId(host, name), predicate: "is", object: kind, source: src },
  {
    subject: unitId(host, name),
    predicate: "on",
    object: hostId(host),
    source: src,
  },
];
const V = view([
  ...unit("postgresql.service", "service"),
  ...unit("bus-drain.service", "service"),
  ...unit("bus-drain.timer", "timer"),
  ...unit("caddy.service", "service"),
  ...unit("nix-gc.timer", "timer"),
  ...unit("net.service", "service"),
  ...unit("reverie.service", "service", "box"),
]);
const about = (section: string, label: string): string[] =>
  inferChecks(
    V,
    readSink(`${section}\t${label}\tfail\n`, "vik", "2026-12-20T01:00:00.000Z")
      .facts,
    "r1",
  ).map((fact) => String(fact.object))
   .sort();

describe("which unit a check is about, from names", () => {
  it("matches a unit's full name in the label", () => {
    expect(about("db", "postgresql.service is active")).toEqual([
      unitId("vik", "postgresql.service"),
    ]);
    expect(about("db", "is postgresql.service, the server, up")).toEqual([
      unitId("vik", "postgresql.service"),
    ]);
  });

  it("matches a base name as a whole word, in the label or as the section", () => {
    expect(about("db", "postgresql accepts connections")).toEqual([
      unitId("vik", "postgresql.service"),
    ]);
    expect(about("caddy", "config validates")).toEqual([
      unitId("vik", "caddy.service"),
    ]);
    expect(about("db", "POSTGRESQL up")).toEqual([
      unitId("vik", "postgresql.service"),
    ]);
  });

  it("does not match inside a longer word, or on a name too short to mean anything", () => {
    expect(about("db", "postgresqlish thing")).toEqual([]);
    expect(about("db", "caddyfile parses")).toEqual([]);
    expect(about("net", "net is up")).toEqual([]);
  });

  it("gives every unit it matches, and none when there is none", () => {
    expect(about("db", "postgresql and caddy agree")).toEqual([
      unitId("vik", "caddy.service"),
      unitId("vik", "postgresql.service"),
    ]);
    expect(about("gpu", "temperature under limit")).toEqual([]);
  });

  it("takes the service when a timer shares its name, unless the timer is named", () => {
    expect(about("bus", "bus-drain lag")).toEqual([
      unitId("vik", "bus-drain.service"),
    ]);
    expect(about("bus", "bus-drain.timer is scheduled")).toEqual([
      unitId("vik", "bus-drain.timer"),
    ]);
    expect(about("nix", "nix-gc ran this week")).toEqual([
      unitId("vik", "nix-gc.timer"),
    ]);
  });

  it("never reaches a unit on another host", () => {
    expect(about("reverie", "reverie is active")).toEqual([]);
  });

  it("says it is a guess, by which rule, on what word", () => {
    const [fact] = inferChecks(
      V,
      readSink("db\tpostgresql up\tok\n", "vik", "2026-12-20T01:00:00.000Z")
        .facts,
      "r1",
    );
    expect(fact).toEqual({
      subject: checkId("vik", "db", "postgresql up"),
      predicate: "checks",
      object: unitId("vik", "postgresql.service"),
      source: {
        kind: "inferred",
        rev: "r1",
        rule: "check-names",
        evidence: "postgresql",
      },
    });
  });
});
