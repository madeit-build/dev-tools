// A host's name is an attribute name in somebody's flake.
import { describe, expect, it } from "vitest";
import { hostId } from "../facts";
import { extract, type Deps } from "./extract";

const deps: Deps = {
  hosts: async () => [
    { name: "vik", kind: "nixos" },
    { name: "a/b", kind: "nixos" },
    { name: "", kind: "nixos" },
  ],
  metadata: async () => ({ revision: "abc123", locks: { nodes: {} } }),
  evaluate: async (_flake, attr) =>
    attr.endsWith("options.systemd")
      ? { services: [], timers: [] }
      : {
          services: {},
          timers: {},
          targets: {},
          sockets: {},
          fingerprints: {},
        },
  now: () => new Date("2026-12-20T02:00:00Z"),
  log: () => {},
};

describe("extract, on a name it cannot make an id from", () => {
  it("leaves the host out, says so, and keeps the rest", async () => {
    const snapshot = await extract(".", deps);
    expect(
      snapshot.facts.filter((f) => f.predicate === "is" && f.object === "host")
                    .map((f) => f.subject),
    ).toEqual([hostId("vik")]);
    expect(
      snapshot.facts.filter((f) => f.subject === "fleet:fleet" && f.predicate === "skipped")
                    .map((f) => f.object),
    ).toEqual([
      "2 hosts have a name that cannot be part of an id (empty, or holding a slash)",
    ]);
  });
});
