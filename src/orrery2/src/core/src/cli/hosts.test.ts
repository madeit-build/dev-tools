// `orrery2 hosts`: where anybody starts who does not know the fleet.
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../extract/extract";
import {
  hostId,
  unitId,
  type Fact,
  type Predicate,
  type Value,
} from "../facts";
import { parseArgs, run, type World } from "./cli";

const source = { kind: "declared", rev: "abc1234" } as const;
const say = (subject: string, predicate: Predicate, object: Value): Fact => ({
  subject,
  predicate,
  object,
  source,
});
const unit = (host: string, name: string, kind: string): Fact[] => [
  say(unitId(host, name), "is", kind),
  say(unitId(host, name), "on", hostId(host)),
];
const SNAPSHOT: Snapshot = {
  rev: "abc1234",
  dirty: false,
  flake: "x",
  at: "2026-12-20T01:00:00.000Z",
  facts: [
    say(hostId("vik"), "is", "host"),
    say(hostId("vik"), "platform", "nixos"),
    ...unit("vik", "a.service", "service"),
    ...unit("vik", "b.service", "service"),
    say(unitId("vik", "a.service"), "requires", unitId("vik", "gone.mount")),
    say(hostId("mac"), "is", "host"),
    say(hostId("mac"), "platform", "darwin"),
    ...unit("mac", "c.agent", "agent"),
    say(hostId("old"), "is", "host"),
    say(hostId("old"), "skipped", "units: eval-error"),
  ],
};
async function hosts(): Promise<[number, string]> {
  let out = "";
  const world = {
    argv: ["hosts"],
    out: (text: string) => {
      out += text;
    },
    err: (text: string) => {
      out += text;
    },
    now: () => new Date("2026-12-20T01:05:00Z"),
    load: async () => SNAPSHOT,
    env: {},
    read: async () => null,
  } as unknown as World;
  return [await run(world), out];
}

describe("orrery2 hosts", () => {
  it("parses with nothing to ask about", () => {
    expect(parseArgs(["hosts"])).toMatchObject({ command: "hosts" });
    expect(parseArgs(["hosts", "vik"])).toBe(
      "hosts takes nothing to ask about",
    );
  });

  it("lists each host with its platform, the units it defines, and any gap", async () => {
    const [code, out] = await hosts();
    expect(code).toBe(0);
    expect(
      out.split("\n").map((line) => line.trim().replace(/\s+/g, " ")),
    ).toEqual([
      "mac darwin 1 unit",
      "old unknown 0 units incomplete: units: eval-error",
      "vik nixos 2 units",
      "snapshot abc1234, 5 minutes old",
      "",
    ]);
  });
});
