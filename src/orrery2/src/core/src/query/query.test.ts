import { describe, expect, it } from "vitest";
import { hostId, moduleId, unitId, type Fact, type Predicate } from "../facts";
import { needs, resolve, show, stops, view, where } from "./index";

const src = { kind: "declared", rev: "r" } as const;
const u = (name: string, host = "vik") => unitId(host, name);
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

// c is required by b, which is required by a. d only wants c, e orders after it.
const CHAIN: Fact[] = [
  is(u("a.service"), "service"),
  is(u("b.service"), "service"),
  is(u("c.service"), "service"),
  is(u("d.service"), "service"),
  is(u("e.service"), "service"),
  rel(u("a.service"), "requires", u("b.service")),
  rel(u("b.service"), "requires", u("c.service")),
  rel(u("d.service"), "wants", u("c.service")),
  rel(u("e.service"), "after", u("c.service")),
];

describe("stops", () => {
  it("walks requirements transitively and says what each stop came through", () => {
    const answer = stops(view(CHAIN), u("c.service"));
    expect(answer.rows).toEqual([
      { unit: u("b.service"), via: "requires", through: u("c.service") },
      { unit: u("a.service"), via: "requires", through: u("b.service") },
    ]);
  });

  it("never follows wants or ordering, and counts what it left running", () => {
    const answer = stops(view(CHAIN), u("c.service"));
    expect(answer.rows.map((row) => row.unit)).not.toContain(u("d.service"));
    expect(answer.notes).toEqual([
      "2 units want or order after these and keep running: d.service, e.service",
    ]);
  });

  it("stands on exactly the facts the walk used", () => {
    expect(stops(view(CHAIN), u("c.service")).because).toEqual([
      rel(u("b.service"), "requires", u("c.service")),
      rel(u("a.service"), "requires", u("b.service")),
    ]);
  });

  it("follows binds-to and part-of as well", () => {
    const facts = [
      rel(u("x.service"), "binds-to", u("m.mount")),
      rel(u("y.service"), "part-of", u("x.service")),
    ];
    expect(
      stops(view(facts), u("m.mount")).rows.map((row) => [row.unit, row.via]),
    ).toEqual([
      [u("x.service"), "binds-to"],
      [u("y.service"), "part-of"],
    ]);
  });

  it("ends on a cycle, naming each unit once", () => {
    const facts = [
      rel(u("a.service"), "requires", u("b.service")),
      rel(u("b.service"), "requires", u("a.service")),
    ];
    expect(stops(view(facts), u("a.service")).rows).toEqual([
      { unit: u("b.service"), via: "requires", through: u("a.service") },
    ]);
  });

  it("keeps hosts apart", () => {
    const facts = [
      rel(u("a.service", "box"), "requires", u("c.service", "box")),
      rel(u("a.service"), "requires", u("c.service")),
    ];
    expect(
      stops(view(facts), u("c.service")).rows.map((row) => row.unit),
    ).toEqual([u("a.service")]);
  });

  it("says so when nothing depends on the unit", () => {
    const answer = stops(view(CHAIN), u("a.service"));
    expect([answer.rows, answer.notes]).toEqual([[], []]);
  });
});

describe("needs", () => {
  it("walks the same requirements the other way", () => {
    expect(needs(view(CHAIN), u("a.service")).rows).toEqual([
      { unit: u("b.service"), via: "requires", through: u("a.service") },
      { unit: u("c.service"), via: "requires", through: u("b.service") },
    ]);
  });

  it("names a requirement nothing on the host defines", () => {
    const facts = [
      is(u("a.service"), "service"),
      rel(u("a.service"), "requires", u("gone.service")),
    ];
    const answer = needs(view(facts), u("a.service"));
    expect(answer.rows.map((row) => row.unit)).toEqual([u("gone.service")]);
    expect(answer.notes).toEqual([
      "required but not defined in this flake: gone.service",
    ]);
  });
});

describe("where", () => {
  const module = moduleId("nix/nixos/night.nix");
  const facts = [
    rel(u("night.service"), "declared-in", module),
    rel(u("night.timer"), "declared-in", module),
    rel(u("schema.service"), "declared-in", module),
    rel(u("night.service"), "declared-in", moduleId("nix/nixos/tuning.nix")),
  ];

  it("names every module that declares the thing, and what else each declares", () => {
    expect(where(view(facts), u("night.service")).rows).toEqual([
      { module, alsoDeclares: [u("night.timer"), u("schema.service")] },
      { module: moduleId("nix/nixos/tuning.nix"), alsoDeclares: [] },
    ]);
  });

  it("says so when no module is known to declare it", () => {
    const answer = where(view(facts), u("stray.service"));
    expect([answer.rows, answer.notes]).toEqual([
      [],
      [
        "no module is recorded as declaring stray.service; it may come from a unit file a package ships",
      ],
    ]);
  });
});

describe("show", () => {
  it("lists every fact about a thing, outgoing then incoming, with where each came from", () => {
    const facts: Fact[] = [
      ...CHAIN,
      {
        subject: u("c.service"),
        predicate: "note",
        object: "hold deploys overnight",
        source: { kind: "noted", by: "matt", at: "t" },
      },
    ];
    expect(show(view(facts), u("c.service")).rows).toEqual([
      {
        direction: "out",
        predicate: "is",
        object: "service",
        source: "declared",
      },
      {
        direction: "out",
        predicate: "note",
        object: "hold deploys overnight",
        source: "noted",
      },
      {
        direction: "in",
        predicate: "after",
        object: u("e.service"),
        source: "declared",
      },
      {
        direction: "in",
        predicate: "requires",
        object: u("b.service"),
        source: "declared",
      },
      {
        direction: "in",
        predicate: "wants",
        object: u("d.service"),
        source: "declared",
      },
    ]);
  });
});

describe("resolve", () => {
  const v = view([
    is(u("caddy.service"), "service"),
    is(u("caddy.service", "box"), "service"),
    is(u("night.timer"), "timer"),
    is(u("night.service"), "service"),
    is(hostId("vik"), "host"),
    rel(u("night.service"), "requires", u("gone.service")),
  ]);

  it("takes a full id, a host and a name, or a bare name, with or without .service", () => {
    expect(resolve(v, u("night.timer"))).toEqual([u("night.timer")]);
    expect(resolve(v, "vik/caddy")).toEqual([u("caddy.service")]);
    expect(resolve(v, "vik/night.timer")).toEqual([u("night.timer")]);
    expect(resolve(v, "night")).toEqual([u("night.service")]);
    expect(resolve(v, "vik")).toEqual([hostId("vik")]);
  });

  it("returns every match when a name is on more than one host, and none for a stranger", () => {
    expect(resolve(v, "caddy")).toEqual([
      u("caddy.service", "box"),
      u("caddy.service"),
    ]);
    expect(resolve(v, "nope")).toEqual([]);
  });

  it("finds a unit that is only ever named by another", () => {
    expect(resolve(v, "vik/gone")).toEqual([u("gone.service")]);
  });
});
