// Findings from a fresh review of milestone 4, each checked against NixOS's
// own switch (switch-to-configuration-ng) before it was written down here.
import { describe, expect, it } from "vitest";
import {
  hostId,
  unitId,
  type Fact,
  type Predicate,
  type Value,
} from "../facts";
import { compare, mapOf, view } from "./index";

const u = (name: string) =>
  unitId("vik", name.includes(".") ? name : `${name}.service`);
interface Spec {
  fp?: string;
  requires?: string[];
  wants?: string[];
  partOf?: string[];
  restart?: boolean;
  lifecycle?: string;
}
function snap(
  rev: string,
  units: Record<string, Spec>,
  extra: Fact[] = [],
): Fact[] {
  const src = { kind: "declared", rev } as const;
  const say = (subject: string, predicate: Predicate, object: Value): Fact => ({
    subject,
    predicate,
    object,
    source: src,
  });
  return [
    say(hostId("vik"), "is", "host"),
    ...Object.entries(units).flatMap(([name, spec]) => {
      const id = u(name);
      const kind = id.slice(id.lastIndexOf(".") + 1);
      const rel = (predicate: Predicate, names: string[] = []) =>
        names.map((to) => say(id, predicate, u(to)));
      return [
        say(id, "is", kind),
        say(id, "on", hostId("vik")),
        say(id, "fingerprint", spec.fp ?? "same"),
        // As the units rule does: only a service carries the switches.
        ...(kind === "service"
          ? [
              say(id, "restart-if-changed", spec.restart ?? true),
              say(id, "stop-if-changed", true),
              say(id, "reload-if-changed", false),
              say(id, "lifecycle", spec.lifecycle ?? "running"),
            ]
          : []),
        ...rel("requires", spec.requires),
        ...rel("wants", spec.wants),
        ...rel("part-of", spec.partOf),
      ];
    }),
    ...extra,
  ];
}
const diff = (before: Record<string, Spec>, after: Record<string, Spec>) =>
  compare(view(snap("old", before)), view(snap("new", after)));
const said = (answer: ReturnType<typeof diff>) =>
  Object.fromEntries(
    answer.rows.map((row) => [row.unit.replace("unit:vik/", ""), row.effect]),
  );

describe("a changed unit that is not a service", () => {
  it("is never stopped for changing when it is a target, and takes nothing down", () => {
    const answer = diff(
      { "gs.target": { fp: "1" }, app: { partOf: ["gs.target"] } },
      { "gs.target": { fp: "2" }, app: { partOf: ["gs.target"] } },
    );
    expect(said(answer)).toEqual({
      "gs.target": "is started again, never stopped",
    });
  });

  it("is left alone when it is a socket, and restarts when it is a timer", () => {
    expect(
      said(
        diff(
          { "x.socket": { fp: "1" }, "y.timer": { fp: "1" } },
          { "x.socket": { fp: "2" }, "y.timer": { fp: "2" } },
        ),
      ),
    ).toEqual({
      "x.socket": "keeps running on the old definition",
      "y.timer": "restarts",
    });
  });
});

describe("a new unit", () => {
  it("is new, and starts only when something in the new revision wants it", () => {
    const answer = diff(
      {},
      { wanted: {}, "tpl@": {}, "multi-user.target": { wants: ["wanted"] } },
    );
    expect(
      answer.rows.map((row) => [
        row.unit.replace("unit:vik/", ""),
        row.effect,
        row.comesBack,
      ]),
    ).toEqual([
      ["multi-user.target", "is new", false],
      ["tpl@.service", "is new", false],
      ["wanted.service", "is new", true],
    ]);
  });
});

describe("a unit that goes down with another", () => {
  it("comes back only when something wants it, even when it changed itself", () => {
    const answer = diff(
      { a: { fp: "1" }, b: { fp: "1", requires: ["a"] } },
      { a: { fp: "2" }, b: { fp: "2", requires: ["a"], restart: false } },
    );
    expect(answer.rows.find((row) => row.unit === u("b"))).toMatchObject({
      effect: "stops with it",
      changed: true,
      comesBack: false,
    });
  });

  it("is listed under the nearest unit that stops, not the first by name", () => {
    // x requires k directly. It also requires y, which requires a.
    const units = (print: string) => ({
      a: { fp: print },
      k: { fp: print },
      y: { requires: ["a"] },
      x: { requires: ["k", "y"] },
    });
    const row = diff(units("1"), units("2")).rows.find(
      (found) => found.unit === u("x"),
    );
    expect([row?.through, row?.via]).toEqual([u("k"), "requires"]);
  });

  it("ends, and lists each unit once, when requires go in a circle", () => {
    const units = (print: string) => ({
      a: { fp: print, requires: ["c"] },
      b: { requires: ["a"] },
      c: { requires: ["b"] },
    });
    expect(said(diff(units("1"), units("2")))).toEqual({
      "a.service": "stops, then starts",
      "b.service": "stops with it",
      "c.service": "stops with it",
    });
  });
});

describe("which hosts were compared", () => {
  const skipped: Fact = {
    subject: hostId("vik"),
    predicate: "skipped",
    object: "units: eval-error",
    source: { kind: "declared", rev: "old" },
  };
  const NONE = { jobs: false, targets: false, ordering: false, quiet: false };

  it("is part of the answer", () => {
    expect(diff({ a: { fp: "1" } }, { a: { fp: "2" } }).compared).toEqual([
      "vik",
    ]);
    expect(
      compare(
        view(snap("old", { a: {} }, [skipped])),
        view(snap("new", { a: {} })),
      ).compared,
    ).toEqual([]);
  });

  it("keeps the deploy lens from calling a host that was not compared untouched", () => {
    const after = view(snap("new", { a: { fp: "2" }, b: { requires: ["a"] } }));
    const comparison = compare(
      view(snap("old", { a: { fp: "1" }, b: { requires: ["a"] } }, [skipped])),
      after,
    );
    const map = mapOf(
      after,
      { kind: "host", host: "vik" },
      "deploy",
      NONE,
      undefined,
      comparison,
    );
    expect(map.nodes.every((node) => node.change === undefined)).toBe(true);
    expect(map.notes).toEqual(["vik is not compared: units: eval-error"]);
  });

  it("carries the comparison's own caveat onto the map of a host that was", () => {
    const after = view(snap("new", { a: { fp: "2" }, b: { requires: ["a"] } }));
    const comparison = compare(
      view(snap("old", { a: { fp: "1" }, b: { requires: ["a"] } })),
      after,
    );
    const map = mapOf(
      after,
      { kind: "host", host: "vik" },
      "deploy",
      NONE,
      undefined,
      comparison,
    );
    expect(map.notes).toEqual([
      "this is what is declared, not what is running: a job that is not running at the switch is not interrupted",
    ]);
    expect(map.nodes.map((node) => node.change?.effect)).toEqual([
      "stops, then starts",
      "stops with it",
    ]);
  });
});
