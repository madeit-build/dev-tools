import { describe, expect, it } from "vitest";
import {
  hostId,
  unitId,
  type Fact,
  type Predicate,
  type Value,
} from "../facts";
import { compare, view } from "./index";

const u = (name: string, host = "vik") =>
  unitId(host, name.includes(".") ? name : `${name}.service`);
interface Spec {
  fp?: string | null;
  kind?: string;
  host?: string;
  requires?: string[];
  wants?: string[];
  partOf?: string[];
  restart?: boolean;
  stop?: boolean;
  reload?: boolean;
}
function snapshot(
  rev: string,
  units: Record<string, Spec>,
  extra: Fact[] = [],
): Fact[] {
  const src = { kind: "declared", rev } as const;
  const hosts = new Set(Object.values(units).map((spec) => spec.host ?? "vik"));
  const say = (subject: string, predicate: Predicate, object: Value): Fact => ({
    subject,
    predicate,
    object,
    source: src,
  });
  return [
    ...[...hosts].map((host) => say(hostId(host), "is", "host")),
    ...Object.entries(units).flatMap(([name, spec]) => {
      const host = spec.host ?? "vik";
      const id = u(name, host);
      const rel = (predicate: Predicate, names: string[] = []) =>
        names.map((to) => say(id, predicate, u(to, host)));
      return [
        say(id, "is", spec.kind ?? "service"),
        say(id, "on", hostId(host)),
        ...(spec.fp === null
          ? []
          : [say(id, "fingerprint", spec.fp ?? "same")]),
        say(id, "restart-if-changed", spec.restart ?? true),
        say(id, "stop-if-changed", spec.stop ?? true),
        say(id, "reload-if-changed", spec.reload ?? false),
        ...rel("requires", spec.requires),
        ...rel("wants", spec.wants),
        ...rel("part-of", spec.partOf),
      ];
    }),
    ...extra,
  ];
}
const diff = (
  before: Record<string, Spec>,
  after: Record<string, Spec>,
  host?: string,
) => compare(view(snapshot("old", before)), view(snapshot("new", after)), host);
const said = (answer: ReturnType<typeof diff>) =>
  answer.rows.map(
    (row) =>
      `${row.unit.replace("unit:", "")}: ${row.effect}${row.through ? ` (${row.via} ${row.through.replace("unit:vik/", "")})` : ""}`,
  );

describe("what a switch does to a unit that changed", () => {
  it("follows the unit's own switches", () => {
    expect(
      said(
        diff(
          {
            a: { fp: "1" },
            b: { fp: "1" },
            c: { fp: "1" },
            d: { fp: "1" },
            e: { fp: "1" },
          },
          {
            a: { fp: "2" },
            b: { fp: "2", stop: false },
            c: { fp: "2", restart: false },
            d: { fp: "2", reload: true },
            e: { fp: "1" },
          },
        ),
      ),
    ).toEqual([
      "vik/a.service: stops, then starts",
      "vik/b.service: restarts",
      "vik/c.service: keeps running on the old definition",
      "vik/d.service: reloads",
    ]);
  });

  it("says a unit is new, or gone, once each, as a rename is", () => {
    expect(said(diff({ old: {} }, { renamed: {} }))).toEqual([
      "vik/old.service: stops and is removed",
      "vik/renamed.service: is new",
    ]);
  });

  it("does not call a unit changed when either side has no fingerprint", () => {
    expect(
      diff(
        { a: { fp: null }, b: { fp: "1" } },
        { a: { fp: "2" }, b: { fp: null } },
      ).rows,
    ).toEqual([]);
  });

  it("says plainly when nothing changes", () => {
    const answer = diff({ a: {} }, { a: {} });
    expect([answer.rows, answer.notes[0]]).toEqual([
      [],
      "nothing declared on vik differs between these revisions",
    ]);
  });
});

describe("what goes down with it", () => {
  it("is the caretaker incident: an unchanged job that required a schema that stops", () => {
    const answer = diff(
      {
        schema: { fp: "1" },
        caretaker: { requires: ["schema"] },
        drain: { requires: ["schema"] },
        "multi-user.target": { kind: "target", fp: null, wants: ["drain"] },
      },
      {
        schema: { fp: "2" },
        caretaker: { requires: ["schema"] },
        drain: { requires: ["schema"] },
        "multi-user.target": { kind: "target", fp: null, wants: ["drain"] },
      },
    );
    expect(answer.rows).toEqual([
      {
        unit: u("schema"),
        changed: true,
        effect: "stops, then starts",
        via: null,
        through: null,
        comesBack: null,
      },
      {
        unit: u("caretaker"),
        changed: false,
        effect: "stops with it",
        via: "requires",
        through: u("schema"),
        comesBack: false,
      },
      {
        unit: u("drain"),
        changed: false,
        effect: "stops with it",
        via: "requires",
        through: u("schema"),
        comesBack: true,
      },
    ]);
    expect(
      answer.because.some(
        (fact) => fact.predicate === "requires"
                  && fact.subject === u("caretaker")
                  && fact.source.kind === "declared"
                  && fact.source.rev === "old",
      ),
    ).toBe(true);
    expect(
      answer.because
        .filter(
          (fact) =>
            fact.predicate === "fingerprint" && fact.subject === u("schema"),
        )
        .map((fact) => fact.object),
    ).toEqual(["1", "2"]);
  });

  it("reads who requires whom from the old revision, since that is what is running", () => {
    const fixed = diff(
      { schema: { fp: "1" }, caretaker: { wants: ["schema"] } },
      { schema: { fp: "2" }, caretaker: { requires: ["schema"] } },
    );
    expect(said(fixed)).toEqual(["vik/schema.service: stops, then starts"]);
  });

  it("carries a restart as a restart, through the same relations", () => {
    expect(
      said(
        diff(
          { a: { fp: "1" }, b: { partOf: ["a"] } },
          { a: { fp: "2", stop: false }, b: { partOf: ["a"] } },
        ),
      ),
    ).toEqual([
      "vik/a.service: restarts",
      "vik/b.service: restarts with it (part-of a.service)",
    ]);
  });

  it("lists a unit once when two changed units reach it, under the nearest", () => {
    expect(
      said(
        diff(
          {
            a: { fp: "1" },
            b: { fp: "1", requires: ["a"] },
            c: { requires: ["b"] },
          },
          {
            a: { fp: "2" },
            b: { fp: "2", requires: ["a"] },
            c: { requires: ["b"] },
          },
        ),
      ),
    ).toEqual([
      "vik/a.service: stops, then starts",
      "vik/b.service: stops, then starts",
      "vik/c.service: stops with it (requires b.service)",
    ]);
  });

  it("follows nothing from a unit that keeps running or only reloads", () => {
    expect(
      said(
        diff(
          { a: { fp: "1" }, b: { requires: ["a"] } },
          { a: { fp: "2", reload: true }, b: { requires: ["a"] } },
        ),
      ),
    ).toEqual(["vik/a.service: reloads"]);
  });

  it("says a unit that would keep running stops anyway when what it requires stops", () => {
    expect(
      said(
        diff(
          { a: { fp: "1" }, b: { fp: "1", requires: ["a"] } },
          { a: { fp: "2" }, b: { fp: "2", requires: ["a"], restart: false } },
        ),
      ),
    ).toEqual([
      "vik/a.service: stops, then starts",
      "vik/b.service: stops with it (requires a.service)",
    ]);
  });
});

describe("hosts", () => {
  const before = {
    a: { fp: "1" },
    x: { fp: "1", host: "box" },
    gone: { host: "old-host" },
  };
  const after = {
    a: { fp: "2" },
    x: { fp: "2", host: "box" },
    fresh: { host: "new-host" },
  };

  it("are each compared, and one can be asked for alone", () => {
    expect(said(diff(before, after))).toEqual([
      "box/x.service: stops, then starts",
      "vik/a.service: stops, then starts",
    ]);
    expect(said(diff(before, after, "box"))).toEqual([
      "box/x.service: stops, then starts",
    ]);
    expect(diff(before, after, "nowhere").notes).toEqual([
      "no host named nowhere in either revision",
    ]);
  });

  it("are said and not compared when only one revision has them, or a rule was skipped", () => {
    expect(diff(before, after).notes).toEqual(
      expect.arrayContaining([
        "new-host is only in the newer revision, and is not compared",
        "old-host is only in the older revision, and is not compared",
      ]),
    );
    const skipped: Fact = {
      subject: hostId("vik"),
      predicate: "skipped",
      object: "units: eval-error",
      source: { kind: "declared", rev: "new" },
    };
    const answer = compare(
      view(snapshot("old", { a: { fp: "1" } })),
      view(snapshot("new", { a: { fp: "2" } }, [skipped])),
    );
    expect([answer.rows, answer.notes]).toEqual([
      [],
      ["vik is not compared: units: eval-error"],
    ]);
  });

  it("always says orrery knows what is declared, not what is running", () => {
    expect(diff({ a: { fp: "1" } }, { a: { fp: "2" } }).notes).toContain(
      "this is what is declared, not what is running: a job that is not running at the switch is not interrupted",
    );
  });
});
