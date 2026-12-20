// A selection that is not on the map is disorienting, so what is selected is
// always drawn, whatever the switches say.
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
const service = (
  name: string,
  lifecycle: string,
  extra: Fact[] = [],
  host = "vik",
): Fact[] => [
  say(u(name, host), "is", "service"),
  rel(u(name, host), "on", hostId(host)),
  say(u(name, host), "lifecycle", lifecycle),
  ...extra,
];
const NONE: Shown = {
  jobs: false,
  targets: false,
  ordering: false,
  quiet: false,
};
const FACTS = [
  ...service("web.service", "running", [
    rel(u("web.service"), "requires", u("db.service")),
  ]),
  ...service("db.service", "running"),
  ...service("job.service", "oneshot", [
    rel(u("job.service"), "requires", u("db.service")),
  ]),
  ...service("lonely.service", "running"),
  ...service("far.service", "running", [], "box"),
];
const at = (pinned?: string) =>
  mapOf(view(FACTS), { kind: "host", host: "vik" }, "runtime", NONE, pinned);
const labels = (pinned?: string) => at(pinned).nodes.map((node) => node.label);

describe("a pinned unit", () => {
  it("is drawn when its kind is switched off, with what joins it to the rest", () => {
    expect(labels()).toEqual(["db.service", "web.service"]);
    expect(labels(u("job.service"))).toEqual([
      "db.service",
      "job.service",
      "web.service",
    ]);
    expect(at(u("job.service")).edges).toContainEqual({
      from: u("job.service"),
      to: u("db.service"),
      predicate: "requires",
      strength: "hard",
    });
  });

  it("is drawn when it is joined to nothing", () => {
    expect(labels(u("lonely.service"))).toEqual([
      "db.service",
      "lonely.service",
      "web.service",
    ]);
  });

  it("is not counted as hidden", () => {
    expect(at(u("job.service")).hidden).toEqual([
      {
        reason: "units nothing here depends on and that depend on nothing here",
        count: 1,
        toggle: "quiet",
        counts: "defined",
      },
    ]);
  });

  it("changes nothing when it is on another host, or is not a unit", () => {
    expect(labels(u("far.service", "box"))).toEqual([
      "db.service",
      "web.service",
    ]);
    expect(labels(hostId("vik"))).toEqual(["db.service", "web.service"]);
  });
});
