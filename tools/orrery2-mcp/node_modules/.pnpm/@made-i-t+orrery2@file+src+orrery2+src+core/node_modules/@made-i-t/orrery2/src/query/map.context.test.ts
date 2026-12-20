// What looking at a real host's default map showed was wrong with it.
import { describe, expect, it } from "vitest";
import {
  hostId,
  unitId,
  type Fact,
  type Predicate,
  type Value,
} from "../facts";
import { mapOf, view, type Shown } from "./index";

const src = { kind: "declared", rev: "r" } as const;
const u = (name: string) => unitId("vik", name);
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
const service = (
  name: string,
  lifecycle: string,
  extra: Fact[] = [],
): Fact[] => [
  say(u(name), "is", "service"),
  rel(u(name), "on", hostId("vik")),
  say(u(name), "lifecycle", lifecycle),
  ...extra,
];
const NONE: Shown = {
  jobs: false,
  targets: false,
  ordering: false,
  quiet: false,
};
const at = (facts: Fact[], shown: Shown = NONE) =>
  mapOf(view(facts), { kind: "host", host: "vik" }, "runtime", shown);

// subscriber (running) requires schema (a job), which requires base (a job).
// stray is a job nothing running needs.
const CHAIN: Fact[] = [
  ...service("subscriber.service", "running", [
    rel(u("subscriber.service"), "requires", u("schema.service")),
  ]),
  ...service("schema.service", "oneshot", [
    rel(u("schema.service"), "requires", u("base.service")),
  ]),
  ...service("base.service", "oneshot"),
  ...service("stray.service", "oneshot", [
    rel(u("stray.service"), "requires", u("base.service")),
  ]),
];

describe("what a drawn unit hard-requires", () => {
  it("is drawn whatever its kind, all the way down, since that chain is what explains a stop", () => {
    const drawn = at(CHAIN);
    expect(drawn.nodes.map((node) => node.label)).toEqual([
      "base.service",
      "schema.service",
      "subscriber.service",
    ]);
    expect(drawn.edges.map((edge) => [edge.from, edge.to])).toEqual([
      [u("schema.service"), u("base.service")],
      [u("subscriber.service"), u("schema.service")],
    ]);
  });

  it("does not pull in a job that only shares a requirement, and counts only what stayed hidden", () => {
    const drawn = at(CHAIN);
    expect(drawn.nodes.map((node) => node.label)).not.toContain(
      "stray.service",
    );
    expect(drawn.hidden).toEqual([
      {
        reason: "jobs that run once, and timers",
        count: 1,
        toggle: "jobs",
        counts: "defined",
      },
    ]);
  });

  it("is not pulled in by a soft dependency or by ordering", () => {
    const soft = [
      ...service("web.service", "running", [
        rel(u("web.service"), "wants", u("job.service")),
        rel(u("web.service"), "after", u("job.service")),
      ]),
      ...service("job.service", "oneshot"),
    ];
    // The job stays out. web's only tie is to it, so web stands alone among
    // what is drawn by default, and is drawn.
    expect(at(soft).nodes.map((node) => node.label)).toEqual(["web.service"]);
  });
});

describe("a unit the flake does not define", () => {
  const facts = [
    ...service("web.service", "running", [
      rel(u("web.service"), "wants", u("network-online.target")),
      rel(u("web.service"), "requires", u("gone.service")),
    ]),
  ];

  it("is drawn when it is a service, and says who might provide it", () => {
    expect(
      at(facts).nodes.find((node) => node.label === "gone.service"),
    ).toEqual({
      id: u("gone.service"),
      label: "gone.service",
      kind: "unit",
      defined: false,
      detail: "not defined in this flake; systemd or a package provides it",
    });
  });

  it("follows the targets switch when it is one of systemd's own targets", () => {
    expect(at(facts).nodes.map((node) => node.label)).toEqual([
      "gone.service",
      "web.service",
    ]);
    expect(
      at(facts, { ...NONE, targets: true }).nodes.map((node) => node.label),
    ).toContain("network-online.target");
  });
});
