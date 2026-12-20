// The deploy lens: the runtime picture, with what a switch would do laid over it.
import { describe, expect, it } from "vitest";
import {
  hostId,
  unitId,
  type Fact,
  type Predicate,
  type Value,
} from "../facts";
import { compare, mapOf, view, type Shown } from "./index";

const u = (name: string) => unitId("vik", `${name}.service`);
function snap(
  rev: string,
  prints: Record<string, string>,
  gone: string[] = [],
): Fact[] {
  const src = { kind: "declared", rev } as const;
  const say = (subject: string, predicate: Predicate, object: Value): Fact => ({
    subject,
    predicate,
    object,
    source: src,
  });
  const unit = (name: string, lifecycle: string, requires: string[] = []) =>
    gone.includes(name)
      ? []
      : [
          say(u(name), "is", "service"),
          say(u(name), "on", hostId("vik")),
          say(u(name), "lifecycle", lifecycle),
          say(u(name), "fingerprint", prints[name] ?? "same"),
          ...requires.map((to) => say(u(name), "requires", u(to))),
        ];
  return [
    say(hostId("vik"), "is", "host"),
    ...unit("db", "running"),
    ...unit("web", "running", ["db"]),
    ...unit("schema", "oneshot"),
    ...unit("caretaker", "oneshot", ["schema"]),
    ...unit("lonely", "running"),
    ...unit("idle-job", "oneshot"),
    ...unit("retired", "running"),
  ];
}
const before = view(snap("old", { schema: "1", lonely: "1" }));
const after = view(snap("new", { schema: "2", lonely: "2" }, ["retired"]));
const changes = compare(before, after);
const NONE: Shown = {
  jobs: false,
  targets: false,
  ordering: false,
  quiet: false,
};
const map = mapOf(
  after,
  { kind: "host", host: "vik" },
  "deploy",
  NONE,
  undefined,
  changes,
);

describe("the deploy lens", () => {
  it("draws everything the switch touches, whatever the switches say, with what it does", () => {
    expect(
      Object.fromEntries(
        map.nodes.map((node) => [node.label, node.change?.effect ?? null]),
      ),
    ).toEqual({
      "caretaker.service": "stops with it",
      "db.service": null,
      "lonely.service": "stops, then starts",
      "schema.service": "stops, then starts",
      "web.service": null,
    });
    expect(
      map.nodes.find((node) => node.label === "caretaker.service")?.change,
    ).toEqual({
      effect: "stops with it",
      changed: false,
      through: u("schema"),
      comesBack: false,
    });
  });

  it("keeps the hidden count honest and says what is gone from the new revision", () => {
    expect(
      map.nodes.length
        + map.hidden.reduce((sum, entry) => sum + entry.count, 0),
    ).toBe(6);
    expect(map.notes).toEqual([
      "this is what is declared, not what is running: a job that is not running at the switch is not interrupted",
      "1 unit stops and is removed, and is not on this map of the new revision: retired.service",
    ]);
  });

  it("says there is nothing to compare against, and draws the runtime picture", () => {
    const bare = mapOf(after, { kind: "host", host: "vik" }, "deploy", NONE);
    expect(bare.notes).toEqual([
      "no comparison is loaded; export with --against <rev>",
    ]);
    expect(bare.nodes.map((node) => node.label)).toEqual([
      "db.service",
      "web.service",
    ]);
  });

  it("leaves change off the other lenses", () => {
    expect(
      mapOf(
        after,
        { kind: "host", host: "vik" },
        "runtime",
        NONE,
        undefined,
        changes,
      ).nodes.every((node) => node.change === undefined),
    ).toBe(true);
  });
});
