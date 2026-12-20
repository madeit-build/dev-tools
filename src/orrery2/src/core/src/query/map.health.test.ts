// The Health lens: the runtime picture, with what a doctor saw laid over it.
import { describe, expect, it } from "vitest";
import { hostId, unitId, type Fact, type Predicate } from "../facts";
import { inferChecks, readSink } from "../observe";
import { mapOf, view, type Shown } from "./index";

const AT = "2026-12-20T01:00:00.000Z";
const src = { kind: "declared", rev: "r1" } as const;
const u = (name: string) => unitId("vik", `${name}.service`);
const unit = (
  name: string,
  lifecycle: string,
  needs: string[] = [],
): Fact[] => [
  { subject: u(name), predicate: "is", object: "service", source: src },
  { subject: u(name), predicate: "on", object: hostId("vik"), source: src },
  { subject: u(name), predicate: "lifecycle", object: lifecycle, source: src },
  ...needs.map((need): Fact => ({
    subject: u(name),
    predicate: "requires" as Predicate,
    object: u(need),
    source: src,
  })),
];
const DECLARED: Fact[] = [
  { subject: hostId("vik"), predicate: "is", object: "host", source: src },
  ...unit("postgresql", "running"),
  ...unit("caddy", "running", ["postgresql"]),
  ...unit("caretaker", "oneshot"),
  ...unit("lonely", "running"),
  ...unit("other-job", "oneshot"),
];
const NONE: Shown = {
  jobs: false,
  targets: false,
  ordering: false,
  quiet: false,
};
const withSink = (rows: string[], complete = true) => {
  const seen = readSink(
    rows.join("\n") + (complete ? "\n__complete__\t__complete__\tok\n" : "\n"),
    "vik",
    AT,
  ).facts;
  return view([
    ...DECLARED,
    ...seen,
    ...inferChecks(view(DECLARED), seen, "r1"),
  ]);
};
const at = (
  v: ReturnType<typeof view>,
  lens: "health" | "runtime" = "health",
) => mapOf(v, { kind: "host", host: "vik" }, lens, NONE);
const SINK = [
  "web\tcaddy is active\tok",
  "jobs\tcaretaker last run\tfail",
  "misc\tlonely answers\twarn",
  "gpu\ttemperature\tfail",
];

describe("the health lens", () => {
  it("gives each unit the worst its checks say, that the link is a guess, and when it was seen", () => {
    const nodes = Object.fromEntries(
      at(withSink(SINK)).nodes.map((node) => [node.label, node.health]),
    );
    expect(nodes["caddy.service"]).toEqual({
      status: "ok",
      inferred: true,
      at: AT,
      checks: 1,
    });
    expect(nodes["caretaker.service"]).toEqual({
      status: "fail",
      inferred: true,
      at: AT,
      checks: 1,
    });
    expect(nodes["postgresql.service"]).toBeNull();
  });

  it("always draws a unit that is failing or warning, whatever the switches say", () => {
    expect(at(withSink(SINK)).nodes.map((node) => node.label)).toEqual([
      "caddy.service",
      "caretaker.service",
      "lonely.service",
      "postgresql.service",
    ]);
    expect(
      at(withSink(SINK), "runtime").nodes.map((node) => node.label),
    ).toEqual(["caddy.service", "postgresql.service"]);
  });

  it("keeps the count of what is hidden honest", () => {
    const map = at(withSink(SINK));
    const hidden = map.hidden.reduce((sum, entry) => sum + entry.count, 0);
    expect(map.nodes.length + hidden).toBe(5);
  });

  it("says how many red checks are about no unit on the map, and when the run did not finish", () => {
    expect(at(withSink(SINK)).notes).toEqual([
      "1 failing or warning check is about no unit orrery could match; why-red vik lists it",
    ]);
    expect(at(withSink(SINK, false)).notes).toContain(
      "incomplete: doctor: the run did not finish",
    );
  });

  it("says there is no doctor run, and draws the runtime picture", () => {
    const map = at(view(DECLARED));
    expect(map.notes).toEqual([
      "no doctor run for vik is loaded, so nothing here has a health; export with --health vik=<sink file>",
    ]);
    expect(map.nodes.map((node) => node.label)).toEqual([
      "caddy.service",
      "postgresql.service",
    ]);
  });

  it("never counts a check as a unit", () => {
    const fleet = mapOf(withSink(SINK), { kind: "fleet" }, "runtime", NONE);
    expect(fleet.nodes.map((node) => [node.label, node.count])).toEqual([
      ["vik", 5],
    ]);
    const everything = mapOf(
      withSink(SINK),
      { kind: "host", host: "vik" },
      "runtime",
      { ...NONE, jobs: true, quiet: true },
    );
    expect(everything.nodes.map((node) => node.kind)).not.toContain("check");
    expect(everything.nodes).toHaveLength(5);
  });

  it("leaves health off the other lenses", () => {
    expect(
      at(withSink(SINK), "runtime").nodes.every(
        (node) => node.health === undefined,
      ),
    ).toBe(true);
  });
});
