// A host where no running unit is connected draws them anyway, and whether
// it does never depends on a switch or on what is selected.
import { describe, expect, it } from "vitest";
import {
  hostId,
  unitId,
  type Fact,
  type Predicate,
  type Value,
} from "../facts";
import { mapOf, resolve, view, type Shown } from "./index";

const u = (name: string) => unitId("vik", name);
const source = { kind: "declared", rev: "r1" } as const;
const say = (subject: string, predicate: Predicate, object: Value): Fact => ({
  subject,
  predicate,
  object,
  source,
});
const unit = (name: string, kind: string, lifecycle: string): Fact[] => [
  say(u(name), "is", kind),
  say(u(name), "on", hostId("vik")),
  say(u(name), "lifecycle", lifecycle),
];
const FACTS = [
  say(hostId("vik"), "is", "host"),
  ...unit("a.service", "service", "running"),
  ...unit("b.service", "service", "running"),
  ...unit("d.daemon", "daemon", "running"),
  ...unit("once.daemon", "daemon", "oneshot"),
  ...unit("j1.service", "service", "oneshot"),
  ...unit("j2.service", "service", "oneshot"),
  say(u("j1.service"), "requires", u("j2.service")),
];
const OFF: Shown = {
  jobs: false,
  targets: false,
  ordering: false,
  quiet: false,
};
const v = view(FACTS);
const drawn = (shown: Shown, pinned?: string): string[] =>
  mapOf(v, { kind: "host", host: "vik" }, "runtime", shown, pinned).nodes.map((node) => node.label)
                                                                   .sort();
const STANDALONE = ["a.service", "b.service", "d.daemon"];

describe("a host whose running units stand alone", () => {
  it("draws them, and counts the jobs once", () => {
    const map = mapOf(v, { kind: "host", host: "vik" }, "runtime", OFF);
    expect(map.nodes.map((node) => node.label).sort()).toEqual(STANDALONE);
    expect(map.hidden.map((hidden) => [hidden.toggle, hidden.count])).toEqual([
      ["jobs", 3],
    ]);
  });

  it("keeps them when jobs are turned on", () => {
    expect(drawn({ ...OFF, jobs: true })).toEqual(
      [...STANDALONE, "j1.service", "j2.service", "once.daemon"].sort(),
    );
  });

  it("keeps them when a job is selected", () => {
    expect(drawn(OFF, u("j1.service"))).toEqual(
      [...STANDALONE, "j1.service", "j2.service"].sort(),
    );
  });

  it("hides what stands alone once a running unit is connected", () => {
    const connected = view([
      ...FACTS,
      say(u("a.service"), "requires", u("b.service")),
    ]);
    const map = mapOf(connected, { kind: "host", host: "vik" }, "runtime", OFF);
    expect(map.nodes.map((node) => node.label).sort()).toEqual([
      "a.service",
      "b.service",
    ]);
    expect(map.hidden.map((hidden) => [hidden.toggle, hidden.count])).toEqual([
      ["jobs", 3],
      ["quiet", 1],
    ]);
  });
});

describe("naming a daemon", () => {
  it("finds it by its bare name", () => {
    expect(resolve(v, "vik/d")).toEqual([u("d.daemon")]);
  });
});
