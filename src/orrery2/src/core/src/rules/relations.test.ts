// What a fresh review of milestone 1 found the rules missing.
import { describe, expect, it } from "vitest";
import { moduleId, unitId, type Fact } from "../facts";
import { provenanceRule } from "./provenance";
import { unitsRule, type RawSystemd } from "./units";

const FLAKE = "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-source";
const plain = (description = "") => ({
  description,
  wantedBy: [],
  requiredBy: [],
  after: [],
  requires: [],
  requisite: [],
  wants: [],
  bindsTo: [],
  partOf: [],
});
const service = (over: object = {}) => ({
  ...plain(),
  restartIfChanged: true,
  stopIfChanged: true,
  reloadIfChanged: false,
  exec: "/bin/true",
  user: null,
  type: null,
  ...over,
});
const RAW: RawSystemd = {
  services: {
    job: service({ requisite: ["schema.service"] }),
    schema: service(),
    db: service(),
  },
  timers: {
    night: { ...plain(), partOf: ["db.service"], calendar: null, unit: null },
  },
  targets: {
    storage: {
      ...plain(),
      requiredBy: ["job.service"],
      bindsTo: ["db.service"],
    },
  },
  sockets: {
    exchange: {
      ...plain(),
      bindsTo: ["db.service"],
      requires: ["schema.service"],
    },
  },
  fingerprints: {},
};
const facts = unitsRule.derive("vik", RAW, "r");
const u = (name: string) => unitId("vik", name);
const has = (
  subject: string,
  predicate: string,
  object: Fact["object"],
): boolean =>
  facts.some(
    (f) =>
      f.subject === subject && f.predicate === predicate && f.object === object,
  );

describe("relations the first cut missed", () => {
  // Requisite= carries a stop exactly as Requires= does.
  it("carries requisite", () => {
    expect(has(u("job.service"), "requisite", u("schema.service"))).toBe(true);
  });

  it("reads every relation from timers, sockets and targets, not only from services", () => {
    expect(has(u("night.timer"), "part-of", u("db.service"))).toBe(true);
    expect(has(u("exchange.socket"), "binds-to", u("db.service"))).toBe(true);
    expect(has(u("exchange.socket"), "requires", u("schema.service"))).toBe(
      true,
    );
    expect(has(u("storage.target"), "binds-to", u("db.service"))).toBe(true);
    expect(has(u("job.service"), "requires", u("storage.target"))).toBe(true);
  });
});

// Every flake input's source is called "source" in the store, so a path with
// its store prefix stripped would make nixpkgs' module read as ours.
describe("where a module came from", () => {
  const defs = {
    services: [
      { file: `${FLAKE}/nix/nixos/night.nix`, names: ["night"] },
      {
        file: "/nix/store/0c5y2k6v8w3zq1x9d4f7g2h5j8l1m4n6-source/nixos/modules/services/db.nix",
        names: ["db"],
      },
    ],
    timers: [],
  };
  const found = provenanceRule.derive("vik", defs, "r", FLAKE);

  it("names a module of this flake by its path in the repository", () => {
    expect(
      found.some(
        (f) => f.subject === u("night.service")
               && f.object === moduleId("nix/nixos/night.nix"),
      ),
    ).toBe(true);
    expect(
      found.some(
        (f) => f.subject === moduleId("nix/nixos/night.nix")
               && f.predicate === "is"
               && f.object === "module",
      ),
    ).toBe(true);
  });

  it("marks a module that came in through an input, so it never reads as ours", () => {
    const outside = moduleId("input/nixos/modules/services/db.nix");
    expect(
      found.some((f) => f.subject === u("db.service") && f.object === outside),
    ).toBe(true);
    expect(
      found.some(
        (f) => f.subject === outside
               && f.predicate === "is"
               && f.object === "input module",
      ),
    ).toBe(true);
    expect(JSON.stringify(found)).not.toMatch(/\/nix\/store/);
  });
});
