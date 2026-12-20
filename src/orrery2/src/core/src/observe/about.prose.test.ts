// Doctor labels are prose and its sections are subsystems. On vik's real run
// the first matcher found a unit for none of seven red checks.
import { describe, expect, it } from "vitest";
import { hostId, unitId, type Fact } from "../facts";
import { view } from "../query";
import { inferChecks } from "./about";
import { readSink } from "./doctor";

const src = { kind: "declared", rev: "r1" } as const;
const unit = (name: string, kind = "service"): Fact[] => [
  { subject: unitId("vik", name), predicate: "is", object: kind, source: src },
  {
    subject: unitId("vik", name),
    predicate: "on",
    object: hostId("vik"),
    source: src,
  },
];
const V = view([
  ...unit("side-quest-caretaker.service"),
  ...unit("side-quest-caretaker.timer", "timer"),
  ...unit("hippocampus-embedder.service"),
  ...unit("hippocampus-schema.service"),
  ...unit("hippocampus-exchange@.service"),
  ...unit("claude-mem-load.service"),
  ...unit("bus-schema.service"),
  ...unit("caddy.service"),
]);
const about = (section: string, label: string): string[] =>
  inferChecks(
    V,
    readSink(`${section}\t${label}\tfail\n`, "vik", "2026-12-20T01:00:00.000Z")
      .facts,
    "r1",
  ).map((fact) => String(fact.object).replace("unit:vik/", ""))
   .sort();

describe("which unit a check is about, from prose", () => {
  it("reads a section written with spaces or underscores as the unit it names", () => {
    expect(
      about("side-quest caretaker", "last run finished in the last 36 hours"),
    ).toEqual(["side-quest-caretaker.service"]);
    expect(about("side_quest_caretaker", "arbiter serves flash-next")).toEqual([
      "side-quest-caretaker.service",
    ]);
  });

  it("matches a unit whose every word is in the section and label together", () => {
    expect(
      about("hippocampus", "the embedder's last run left nothing pending"),
    ).toEqual(["hippocampus-embedder.service"]);
    expect(about("bus", "the schema is applied")).toEqual([
      "bus-schema.service",
    ]);
    expect(about("claude-mem", "claude-mem-load not failed")).toEqual([
      "claude-mem-load.service",
    ]);
    expect(about("hippocampus-exchange", "a consumer is bound")).toEqual([
      "hippocampus-exchange@.service",
    ]);
  });

  it("does not match on some of a unit's words", () => {
    expect(
      about(
        "hippocampus",
        "the embeddings endpoint answers with a 768-number vector",
      ),
    ).toEqual([]);
    expect(about("shadow", "the decisions endpoint scores the probe")).toEqual(
      [],
    );
    expect(
      about("claude-mem", "staging is owned by the shipper account"),
    ).toEqual([]);
  });
});
