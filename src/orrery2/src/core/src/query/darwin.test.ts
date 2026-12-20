// A Mac in the views: drawn like any host, and never given NixOS's switch.
import { describe, expect, it } from "vitest";
import {
  hostId,
  unitId,
  type Fact,
  type Predicate,
  type Value,
} from "../facts";
import { compare, mapOf, resolve, view, type Shown } from "./index";

const agent = (name: string) => unitId("mac", `${name}.agent`);
function snap(rev: string, print: string, platform: string | null): Fact[] {
  const source = { kind: "declared", rev } as const;
  const say = (subject: string, predicate: Predicate, object: Value): Fact => ({
    subject,
    predicate,
    object,
    source,
  });
  const unit = (name: string, lifecycle: string) => [
    say(agent(name), "is", "agent"),
    say(agent(name), "on", hostId("mac")),
    say(agent(name), "lifecycle", lifecycle),
    say(agent(name), "fingerprint", name === "publish" ? print : "same"),
    ...(name === "publish" ? [say(agent(name), "schedule", "every 900s")] : []),
  ];
  return [
    say(hostId("mac"), "is", "host"),
    ...(platform ? [say(hostId("mac"), "platform", platform)] : []),
    ...unit("colima", "running"),
    ...unit("publish", "oneshot"),
  ];
}
const QUIET: Shown = {
  jobs: false,
  targets: false,
  ordering: false,
  quiet: false,
};

describe("comparing a Mac", () => {
  it("does not compare it, and says orrery does not know launchd's switch", () => {
    const answer = compare(
      view(snap("r1", "a", "darwin")),
      view(snap("r2", "b", "darwin")),
    );
    expect(answer.rows).toEqual([]);
    expect(answer.compared).toEqual([]);
    expect(answer.notes).toEqual([
      "mac is not compared: orrery knows what NixOS's switch does, not launchd's",
    ]);
  });

  it("still compares a host from a snapshot taken before platforms were recorded", () => {
    const answer = compare(
      view(snap("r1", "a", null)),
      view(snap("r2", "b", null)),
    );
    expect(answer.compared).toEqual(["mac"]);
    expect(answer.rows.map((row) => row.unit)).toEqual([agent("publish")]);
  });
});

describe("a Mac on the map", () => {
  const v = view(snap("r1", "a", "darwin"));

  it("draws a kept-alive agent and counts a oneshot agent as a job", () => {
    const map = mapOf(v, { kind: "host", host: "mac" }, "runtime", QUIET);
    expect(map.nodes.map((node) => node.id)).toEqual([agent("colima")]);
    expect(map.hidden.find((hidden) => hidden.toggle === "jobs")?.count).toBe(
      1,
    );
  });

  it("draws the oneshot agent when jobs are shown", () => {
    const map = mapOf(v, { kind: "host", host: "mac" }, "runtime", {
      ...QUIET,
      jobs: true,
    });
    expect(map.nodes.map((node) => node.id).sort()).toEqual([
      agent("colima"),
      agent("publish"),
    ]);
  });

  it("reads not compared under the deploy lens, never not touched", () => {
    const comparison = compare(view(snap("r0", "z", "darwin")), v);
    const map = mapOf(
      v,
      { kind: "host", host: "mac" },
      "deploy",
      QUIET,
      undefined,
      comparison,
    );
    expect(map.nodes.every((node) => node.change === undefined)).toBe(true);
    expect(JSON.stringify(map)).toContain("launchd");
  });
});

describe("what a launchd job says under its name", () => {
  it("is what starts it, when it has no description", () => {
    const map = mapOf(
      view(snap("r1", "a", "darwin")),
      { kind: "host", host: "mac" },
      "runtime",
      { ...QUIET, jobs: true },
    );
    expect(map.nodes.find((node) => node.id === agent("publish"))?.detail).toBe(
      "every 900s",
    );
  });
});

describe("naming a launchd job", () => {
  it("finds an agent by its bare name, as it finds a service", () => {
    const v = view(snap("r1", "a", "darwin"));
    expect(resolve(v, "mac/colima")).toEqual([agent("colima")]);
    expect(resolve(v, "colima")).toEqual([agent("colima")]);
  });
});
