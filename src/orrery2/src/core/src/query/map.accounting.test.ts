// "Nothing is dropped silently" is a promise about counting. A fresh review
// found units that were neither drawn nor counted.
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
const unit = (name: string, kind: string, extra: Fact[] = []): Fact[] => [
  say(u(name), "is", kind),
  rel(u(name), "on", hostId("vik")),
  ...extra,
];
const service = (name: string, lifecycle: string, extra: Fact[] = []): Fact[] =>
  unit(name, "service", [say(u(name), "lifecycle", lifecycle), ...extra]);

const FACTS: Fact[] = [
  say(hostId("vik"), "is", "host"),
  ...service("web.service", "running", [
    rel(u("web.service"), "requires", u("db.service")),
    rel(u("web.service"), "requires", u("data.mount")),
    rel(u("web.service"), "wants", u("network-online.target")),
    rel(u("web.service"), "requires", unitId("box", "far.service")),
  ]),
  ...service("db.service", "running"),
  ...service("lonely.service", "running"),
  ...service("joined-job.service", "oneshot", [
    rel(u("joined-job.service"), "requires", u("db.service")),
  ]),
  ...service("stray-job.service", "oneshot"),
  ...unit("joined-job.timer", "timer", [
    rel(u("joined-job.timer"), "starts", u("joined-job.service")),
  ]),
  ...unit("orphan.timer", "timer", [
    rel(u("orphan.timer"), "starts", u("nowhere.service")),
  ]),
  ...unit("bare.timer", "timer"),
  ...unit("multi-user.target", "target"),
];
const DEFINED = 9;
const NONE: Shown = {
  jobs: false,
  targets: false,
  ordering: false,
  quiet: false,
};
const at = (shown: Partial<Shown> = {}, pinned?: string) =>
  mapOf(
    view(FACTS),
    { kind: "host", host: "vik" },
    "runtime",
    { ...NONE, ...shown },
    pinned,
  );
const hiddenTotal = (map: ReturnType<typeof at>) =>
  map.hidden.filter((entry) => entry.counts === "defined")
            .reduce((sum, entry) => sum + entry.count, 0);
const drawnDefined = (map: ReturnType<typeof at>) =>
  map.nodes.filter((node) => node.defined).length;

describe("every defined unit is drawn or counted, exactly once", () => {
  it("holds whatever is switched on", () => {
    const combinations: Partial<Shown>[] = [
      {},
      { jobs: true },
      { targets: true },
      { quiet: true },
      { jobs: true, quiet: true },
      { jobs: true, targets: true, quiet: true, ordering: true },
    ];
    for (const shown of combinations) {
      const map = at(shown);
      expect([shown, drawnDefined(map) + hiddenTotal(map)]).toEqual([
        shown,
        DEFINED,
      ]);
    }
  });

  it("holds when a hidden unit is pinned", () => {
    const map = at({}, u("stray-job.service"));
    expect(drawnDefined(map) + hiddenTotal(map)).toBe(DEFINED);
  });

  it("draws everything when everything is switched on", () => {
    const map = at({ jobs: true, targets: true, quiet: true });
    expect(drawnDefined(map)).toBe(DEFINED);
    expect(map.hidden).toEqual([]);
  });
});

describe("timers", () => {
  it("are counted with the jobs they are hidden with, and say so", () => {
    expect(at().hidden.find((entry) => entry.toggle === "jobs")).toEqual({
      reason: "jobs that run once, and timers",
      count: 5,
      toggle: "jobs",
      counts: "defined",
    });
  });

  it("are drawn with the jobs switch even when what they start is undefined or unsaid", () => {
    const labels = at({ jobs: true, quiet: true }).nodes.map(
      (node) => node.label,
    );
    expect(labels).toContain("orphan.timer");
    expect(labels).toContain("bare.timer");
    expect(labels).toContain("nowhere.service");
  });
});

describe("what the flake does not define", () => {
  it("counts the mounts and targets it left out, under the switch that draws them", () => {
    expect(at().hidden.filter((entry) => entry.counts === "undefined")).toEqual(
      [
        {
          reason: "mounts and targets that systemd or a package provides",
          count: 2,
          toggle: "targets",
          counts: "undefined",
        },
      ],
    );
    expect(at({ targets: true }).nodes.map((node) => node.label)).toEqual(
      expect.arrayContaining(["data.mount", "network-online.target"]),
    );
  });
});

describe("a relation to another host", () => {
  it("is not drawn, and is said", () => {
    const map = at();
    expect(map.nodes.map((node) => node.label)).not.toContain("far.service");
    expect(map.notes).toEqual([
      "1 relation points at a unit on another host and is not drawn: web.service requires box/far.service",
    ]);
  });
});
