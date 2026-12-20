import { describe, expect, it } from "vitest";
import {
  hostId,
  moduleId,
  unitId,
  type Fact,
  type Predicate,
  type Value,
} from "../facts";
import { mapOf, view, type Shown } from "./index";

const src = { kind: "declared", rev: "r" } as const;
const u = (name: string, host = "vik") => unitId(host, name);
const rel = (from: string, predicate: Predicate, to: string): Fact => ({
  subject: from,
  predicate,
  object: to,
  source: src,
});
const say = (id: string, predicate: Predicate, value: Value): Fact => ({
  subject: id,
  predicate,
  object: value,
  source: src,
});
const unit = (
  name: string,
  kind: string,
  extra: Fact[] = [],
  host = "vik",
): Fact[] => [
  say(u(name, host), "is", kind),
  rel(u(name, host), "on", hostId(host)),
  ...extra,
];

const FACTS: Fact[] = [
  say(hostId("vik"), "is", "host"),
  say(hostId("box"), "is", "host"),
  ...unit("db.service", "service", [
    say(u("db.service"), "lifecycle", "running"),
    say(u("db.service"), "description", "the database"),
  ]),
  ...unit("schema.service", "service", [
    say(u("schema.service"), "lifecycle", "oneshot"),
    rel(u("schema.service"), "requires", u("db.service")),
  ]),
  ...unit("web.service", "service", [
    say(u("web.service"), "lifecycle", "running"),
    rel(u("web.service"), "requires", u("db.service")),
    rel(u("web.service"), "wants", u("schema.service")),
    rel(u("web.service"), "after", u("db.service")),
    rel(u("web.service"), "requires", u("ghost.service")),
  ]),
  ...unit("lonely.service", "service", [
    say(u("lonely.service"), "lifecycle", "running"),
  ]),
  ...unit("night.service", "service", [
    say(u("night.service"), "lifecycle", "oneshot"),
  ]),
  ...unit("night.timer", "timer", [
    rel(u("night.timer"), "starts", u("night.service")),
    say(u("night.timer"), "schedule", "*-*-* 04:30:00"),
  ]),
  ...unit("multi-user.target", "target", [
    rel(u("multi-user.target"), "wants", u("web.service")),
  ]),
  ...unit(
    "app.service",
    "service",
    [say(u("app.service", "box"), "lifecycle", "running")],
    "box",
  ),
  rel(u("web.service"), "declared-in", moduleId("nix/nixos/web.nix")),
  say(moduleId("nix/nixos/web.nix"), "is", "module"),
  rel(u("db.service"), "declared-in", moduleId("input/nixos/modules/db.nix")),
  say(moduleId("input/nixos/modules/db.nix"), "is", "input module"),
];

const NONE: Shown = {
  jobs: false,
  targets: false,
  ordering: false,
  quiet: false,
};
const ALL: Shown = { jobs: true, targets: true, ordering: true, quiet: true };
const v = view(FACTS);
const at = (shown: Shown, lens: "runtime" | "declaration" = "runtime") =>
  mapOf(v, { kind: "host", host: "vik" }, lens, shown);
const ids = (nodes: { id: string }[]) => nodes.map((node) => node.id);

describe("the fleet", () => {
  it("is one node per host, with how many units each holds, and no edges", () => {
    const fleet = mapOf(v, { kind: "fleet" }, "runtime", NONE);
    expect(fleet.nodes).toEqual([
      {
        id: hostId("box"),
        label: "box",
        kind: "host",
        defined: true,
        detail: null,
        count: 1,
      },
      {
        id: hostId("vik"),
        label: "vik",
        kind: "host",
        defined: true,
        detail: null,
        count: 7,
      },
    ]);
    expect(fleet.edges).toEqual([]);
  });

  it("says a host is incomplete when a rule was skipped on it", () => {
    const skipped = view([
      ...FACTS,
      say(hostId("box"), "skipped", "units: eval-error"),
    ]);
    const box = mapOf(skipped, { kind: "fleet" }, "runtime", NONE).nodes.find(
      (node) => node.id === hostId("box"),
    );
    expect(box?.detail).toBe("incomplete: units: eval-error");
    expect(
      mapOf(skipped, { kind: "host", host: "box" }, "runtime", NONE).notes,
    ).toEqual(["incomplete: units: eval-error"]);
  });
});

describe("a host, by default", () => {
  it("draws the running services that depend on something, and what they depend on", () => {
    expect(ids(at(NONE).nodes)).toEqual([
      u("db.service"),
      u("ghost.service"),
      u("web.service"),
    ]);
  });

  it("draws a hard dependency as hard and a soft one as soft, and no ordering", () => {
    expect(at(NONE).edges).toEqual([
      {
        from: u("web.service"),
        to: u("db.service"),
        predicate: "requires",
        strength: "hard",
      },
      {
        from: u("web.service"),
        to: u("ghost.service"),
        predicate: "requires",
        strength: "hard",
      },
    ]);
  });

  it("marks a unit that is named and never defined, and labels a unit by its name", () => {
    const ghost = at(NONE).nodes.find((node) => node.id === u("ghost.service"));
    expect(ghost).toEqual({
      id: u("ghost.service"),
      label: "ghost.service",
      kind: "unit",
      defined: false,
      detail: "not defined in this flake; systemd or a package provides it",
    });
    expect(
      at(NONE).nodes.find((node) => node.id === u("db.service")),
    ).toMatchObject({
      label: "db.service",
      kind: "service",
      detail: "the database",
    });
  });

  it("counts everything it left out, by reason, each with the switch that brings it back", () => {
    expect(at(NONE).hidden).toEqual([
      {
        reason: "jobs that run once, and timers",
        count: 3,
        toggle: "jobs",
        counts: "defined",
      },
      {
        reason: "targets and sockets",
        count: 1,
        toggle: "targets",
        counts: "defined",
      },
      {
        reason: "units nothing here depends on and that depend on nothing here",
        count: 1,
        toggle: "quiet",
        counts: "defined",
      },
    ]);
  });

  it("keeps hosts apart", () => {
    expect(
      ids(mapOf(v, { kind: "host", host: "box" }, "runtime", ALL).nodes),
    ).toEqual([u("app.service", "box")]);
  });
});

describe("a host, with more shown", () => {
  it("adds jobs, and the timer beside the job it starts", () => {
    const shown = at({ ...NONE, jobs: true });
    expect(ids(shown.nodes)).toEqual([
      u("db.service"),
      u("ghost.service"),
      u("night.service"),
      u("night.timer"),
      u("schema.service"),
      u("web.service"),
    ]);
    expect(shown.edges).toContainEqual({
      from: u("night.timer"),
      to: u("night.service"),
      predicate: "starts",
      strength: "hard",
    });
    expect(shown.edges).toContainEqual({
      from: u("web.service"),
      to: u("schema.service"),
      predicate: "wants",
      strength: "soft",
    });
    expect(
      shown.nodes.find((node) => node.id === u("night.timer"))?.detail,
    ).toBe("*-*-* 04:30:00");
  });

  it("adds ordering only when asked, and quiet units only when asked", () => {
    expect(at({ ...NONE, ordering: true }).edges).toContainEqual({
      from: u("web.service"),
      to: u("db.service"),
      predicate: "after",
      strength: "order",
    });
    expect(ids(at({ ...NONE, quiet: true }).nodes)).toContain(
      u("lonely.service"),
    );
    expect(at(ALL).hidden).toEqual([]);
  });

  it("adds targets when asked", () => {
    const shown = at({ ...NONE, targets: true });
    expect(ids(shown.nodes)).toContain(u("multi-user.target"));
    expect(shown.edges).toContainEqual({
      from: u("multi-user.target"),
      to: u("web.service"),
      predicate: "wants",
      strength: "soft",
    });
  });
});

describe("the declaration lens", () => {
  it("adds each module that declares a drawn unit, ours and an input's told apart", () => {
    const shown = at(NONE, "declaration");
    expect(shown.nodes.filter((node) => node.kind.includes("module"))).toEqual([
      {
        id: moduleId("input/nixos/modules/db.nix"),
        label: "nixos/modules/db.nix",
        kind: "input module",
        defined: true,
        detail: "from an input, not this flake",
      },
      {
        id: moduleId("nix/nixos/web.nix"),
        label: "nix/nixos/web.nix",
        kind: "module",
        defined: true,
        detail: null,
      },
    ]);
    expect(shown.edges).toContainEqual({
      from: u("web.service"),
      to: moduleId("nix/nixos/web.nix"),
      predicate: "declared-in",
      strength: "declared",
    });
    expect(shown.edges.filter((edge) => edge.strength === "hard")).toEqual([]);
  });
});

describe("the picture", () => {
  it("is the same whatever order the facts came in", () => {
    expect(
      mapOf(
        view([...FACTS].reverse()),
        { kind: "host", host: "vik" },
        "runtime",
        ALL,
      ),
    ).toEqual(at(ALL));
  });
});
