// The one suite that needs a working nix. Every other test hands a rule an
// answer somebody wrote down; this one asks Nix, so it is the only proof
// that the projections evaluate and mean what the rules take them to mean.
//
// The fixture flake must be tracked by git: a flake inside a repository is
// invisible to Nix until it is.
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { beforeAll, describe, expect, it } from "vitest";
import { moduleId, unitId, type Fact } from "../facts";
import { needs, stops, view, where } from "../query";
import { extract, SYSTEM, type Snapshot } from "./extract";

const FLAKE = resolve(__dirname, "../../../../fixtures/flake");

// Decided at module scope, not in a hook: `it.runIf` reads its condition when
// the test is defined, so deciding later would skip everything and report green.
const available = await promisify(execFile)("nix", ["--version"]).then(
  () => true,
  () => false,
);

const u = (name: string) => unitId("testbox", name);

describe.runIf(available)("against a real evaluation", () => {
  let snapshot: Snapshot;
  const has = (
    subject: string,
    predicate: string,
    object: Fact["object"],
  ): boolean =>
    snapshot.facts.some(
      (f) => f.subject === subject
             && f.predicate === predicate
             && f.object === object,
    );

  beforeAll(async () => {
    snapshot = await extract(FLAKE, { ...SYSTEM, log: () => {} });
  }, 600_000);

  it("evaluates every rule on the host, skipping none", () => {
    expect(snapshot.facts.filter((f) => f.predicate === "skipped")).toEqual([]);
  });

  it("reads each relation as what it is", () => {
    expect(has(u("night.service"), "wants", u("schema.service"))).toBe(true);
    expect(has(u("night.service"), "requires", u("db.service"))).toBe(true);
    expect(has(u("strict.service"), "requisite", u("schema.service"))).toBe(
      true,
    );
    expect(has(u("strict.service"), "binds-to", u("db.service"))).toBe(true);
    expect(has(u("night.timer"), "part-of", u("db.service"))).toBe(true);
    expect(has(u("report.service"), "requires", u("schema.service"))).toBe(
      true,
    );
    expect(has(u("night.timer"), "starts", u("night.service"))).toBe(true);
    expect(has(u("night.timer"), "schedule", "*-*-* 04:30:00")).toBe(true);
    expect(has(u("night.service"), "restart-if-changed", false)).toBe(true);
  });

  it("answers what stops with the database, and leaves the unit that only wants the schema out of the schema's answer", () => {
    const withDb = stops(view(snapshot.facts), u("db.service")).rows.map(
      (row) => row.unit,
    );
    for (const unit of [
      "schema.service",
      "night.service",
      "strict.service",
      "night.timer",
      "report.service",
    ]) {
      expect(withDb).toContain(u(unit));
    }
    const withSchema = stops(view(snapshot.facts), u("schema.service")).rows.map((row) => row.unit)
                                                                       .sort();
    expect(withSchema).toEqual([u("report.service"), u("strict.service")]);
    expect(
      needs(view(snapshot.facts), u("report.service")).rows.map(
        (row) => row.unit,
      ),
    ).toEqual([u("schema.service"), u("db.service")]);
  });

  it("tells this flake's two modules apart, and both from nixpkgs", () => {
    const v = view(snapshot.facts);
    expect(where(v, u("night.service")).rows.map((row) => row.module)).toEqual([
      moduleId("src/orrery2/fixtures/flake/night.nix"),
    ]);
    expect(where(v, u("schema.service")).rows.map((row) => row.module)).toEqual(
      [moduleId("src/orrery2/fixtures/flake/base.nix")],
    );
    const upstream = snapshot.facts.filter(
      (f) => f.predicate === "is" && f.object === "input module",
    );
    expect(upstream.length).toBeGreaterThan(0);
    expect(upstream.every((f) => f.subject.startsWith("module:input/"))).toBe(
      true,
    );
  });

  it("gives every unit a fingerprint, keeps the program and drops its arguments", () => {
    expect(
      snapshot.facts.some(
        (f) =>
          f.subject === u("night.service") && f.predicate === "fingerprint",
      ),
    ).toBe(true);
    expect(has(u("night.service"), "exec", "/bin/sh")).toBe(true);
    const text = JSON.stringify(snapshot);
    expect(text).not.toContain("hunter2");
    expect(text).not.toMatch(/\/nix\/store\/[0-9a-z]{32}/);
    expect(text).not.toMatch(/\/(Users|home)\/[a-z]/);
  });
});
