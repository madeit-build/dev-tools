import { describe, expect, it } from "vitest";
import {
  checkFact,
  factKey,
  hostId,
  moduleId,
  unitId,
  type Fact,
} from "../facts";
import { RULES } from "./registry";
import { unitsRule, type RawSystemd } from "./units";
import { provenanceRule } from "./provenance";

const service = (
  over: Partial<RawSystemd["services"][string]> = {},
): RawSystemd["services"][string] => ({
  description: "",
  wantedBy: [],
  requiredBy: [],
  after: [],
  requires: [],
  wants: [],
  bindsTo: [],
  partOf: [],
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
    schema: service({
      description: "apply the schema",
      type: "oneshot",
      requires: ["db.service"],
      after: ["db.service"],
      wantedBy: ["multi-user.target"],
    }),
    night: service({
      description: "the night job",
      type: "oneshot",
      user: "night",
      requires: ["db.service"],
      wants: ["schema.service", "network-online.target"],
      after: ["schema.service"],
      restartIfChanged: false,
      exec: [
        "",
        "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-night/bin/night run",
      ],
    }),
    db: service({
      description: "the database",
      requiredBy: ["schema.service"],
      bindsTo: ["data.mount"],
      partOf: ["storage.target"],
    }),
    hollow: service({ exec: null, description: "ordering only" }),
  },
  timers: {
    night: {
      description: "nightly",
      wantedBy: ["timers.target"],
      calendar: "*-*-* 04:30:00",
      unit: null,
    },
  },
  targets: {
    storage: {
      description: "storage is up",
      requires: [],
      wants: ["db.service"],
      after: [],
    },
  },
  sockets: {
    exchange: { description: "exchange socket", wantedBy: ["sockets.target"] },
  },
  fingerprints: {
    "night.service": "aaa",
    "db.service": "bbb",
    "night.timer": "ccc",
    "schema.service": "ddd",
  },
};

const facts = unitsRule.derive("vik", RAW, "rev1");
const has = (
  subject: string,
  predicate: string,
  object: Fact["object"],
): boolean =>
  facts.some(
    (f) =>
      f.subject === subject && f.predicate === predicate && f.object === object,
  );
const u = (name: string) => unitId("vik", name);

describe("the units rule", () => {
  it("tells requires from wants from ordering", () => {
    expect(has(u("night.service"), "requires", u("db.service"))).toBe(true);
    expect(has(u("night.service"), "wants", u("schema.service"))).toBe(true);
    expect(has(u("night.service"), "after", u("schema.service"))).toBe(true);
    expect(has(u("night.service"), "requires", u("schema.service"))).toBe(
      false,
    );
  });

  it("carries binds-to and part-of, to units of any kind", () => {
    expect(has(u("db.service"), "binds-to", u("data.mount"))).toBe(true);
    expect(has(u("db.service"), "part-of", u("storage.target"))).toBe(true);
  });

  it("states requiredBy and wantedBy from the other unit's side", () => {
    expect(has(u("schema.service"), "requires", u("db.service"))).toBe(true);
    expect(has(u("multi-user.target"), "wants", u("schema.service"))).toBe(
      true,
    );
    expect(has(u("timers.target"), "wants", u("night.timer"))).toBe(true);
  });

  it("makes every unit a subject, whatever its kind and whether or not it runs anything", () => {
    expect(has(u("night.service"), "is", "service")).toBe(true);
    expect(has(u("storage.target"), "is", "target")).toBe(true);
    expect(has(u("night.timer"), "is", "timer")).toBe(true);
    expect(has(u("exchange.socket"), "is", "socket")).toBe(true);
    expect(has(u("hollow.service"), "is", "service")).toBe(true);
    expect(
      facts.some(
        (f) => f.subject === u("hollow.service") && f.predicate === "exec",
      ),
    ).toBe(false);
    expect(has(u("night.service"), "on", hostId("vik"))).toBe(true);
  });

  it("says what a timer and a socket start, and when", () => {
    expect(has(u("night.timer"), "starts", u("night.service"))).toBe(true);
    expect(has(u("night.timer"), "schedule", "*-*-* 04:30:00")).toBe(true);
    expect(has(u("exchange.socket"), "starts", u("exchange.service"))).toBe(
      true,
    );
  });

  it("carries a unit's metadata, its deploy flags and its fingerprint", () => {
    expect(has(u("night.service"), "runs-as", "night")).toBe(true);
    expect(has(u("night.service"), "lifecycle", "oneshot")).toBe(true);
    expect(has(u("db.service"), "lifecycle", "running")).toBe(true);
    expect(has(u("night.service"), "restart-if-changed", false)).toBe(true);
    expect(has(u("db.service"), "restart-if-changed", true)).toBe(true);
    expect(has(u("night.service"), "fingerprint", "aaa")).toBe(true);
    expect(has(u("night.timer"), "fingerprint", "ccc")).toBe(true);
    // systemd's reset idiom: a leading empty entry is dropped, not shown.
    expect(
      has(
        u("night.service"),
        "exec",
        "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-night/bin/night",
      ),
    ).toBe(true);
  });

  // Arguments are free-form text, and free-form text cannot be allowlisted.
  // A secret can sit in one a dozen ways, so none of them is kept.
  it("keeps the program a unit runs and none of its arguments", () => {
    const exec = (line: unknown): Fact["object"] | undefined =>
      unitsRule
        .derive(
          "vik",
          { ...RAW, services: { x: service({ exec: line }) } },
          "r",
        )
        .find((f) => f.predicate === "exec")?.object;
    for (const line of [
      "/bin/app --env=DB_PASSWORD=hunter2",
      "/bin/app --from-literal=password=hunter2",
      "/bin/app --token 'hunter2 two'",
      "/bin/app redis://:hunter2@cache",
      "/bin/app -H 'X-Api-Key: hunter2'",
      '/bin/app --password="hunter2"',
    ])
      expect(exec(line)).toBe("/bin/app");
    expect(exec("-/bin/may-fail --x")).toBe("/bin/may-fail");
    expect(exec("@+/bin/odd arg0")).toBe("/bin/odd");
    expect(exec(["/bin/first a", "/bin/second b"])).toBe(
      "/bin/first ; /bin/second",
    );
    expect(exec("   ")).toBeUndefined();
  });

  it("states each thing once, and the same way whatever order the input came in", () => {
    expect(new Set(facts.map(factKey)).size).toBe(facts.length);
    const shuffled: RawSystemd = {
      ...RAW,
      services: Object.fromEntries(Object.entries(RAW.services).reverse()),
    };
    expect(unitsRule.derive("vik", shuffled, "rev1")).toEqual(facts);
  });

  it("stamps every fact as declared at the revision it was read from", () => {
    expect(
      facts.every(
        (f) => f.source.kind === "declared" && f.source.rev === "rev1",
      ),
    ).toBe(true);
  });
});

describe("the provenance rule", () => {
  const defs = {
    services: [
      {
        file: "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-source/nix/nixos/night.nix",
        names: ["night", "schema"],
      },
      {
        file: "/nix/store/0c5y2k6v8w3zq1x9d4f7g2h5j8l1m4n6-nixos/nixos/modules/services/db.nix",
        names: ["db"],
      },
      {
        file: "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-source/nix/nixos/tuning.nix",
        names: ["db"],
      },
    ],
    timers: [
      {
        file: "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-source/nix/nixos/night.nix",
        names: ["night"],
      },
    ],
  };
  const found = provenanceRule.derive("vik", defs, "rev1");

  it("names the module that declares each unit, by kind", () => {
    const night = moduleId(
      "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-source/nix/nixos/night.nix",
    );
    expect(found).toContainEqual({
      subject: u("night.service"),
      predicate: "declared-in",
      object: night,
      source: { kind: "declared", rev: "rev1" },
    });
    expect(
      found.some(
        (f) => f.subject === u("night.timer")
               && f.predicate === "declared-in"
               && f.object === night,
      ),
    ).toBe(true);
    expect(
      found.some(
        (f) =>
          f.subject === night && f.predicate === "is" && f.object === "module",
      ),
    ).toBe(true);
  });

  it("keeps every module when several define one unit", () => {
    expect(
      found.filter(
        (f) => f.subject === u("db.service") && f.predicate === "declared-in",
      ).length,
    ).toBe(2);
  });
});

describe("the registry", () => {
  it("holds every rule once, each naming what it reads", () => {
    expect(RULES.map((rule) => rule.name)).toEqual([
      "units",
      "provenance",
      "launchd",
      "home-agents",
    ]);
    for (const rule of RULES)
      expect(rule.reads.apply.length > 0 && rule.reads.attr.length > 0).toBe(
        true,
      );
  });

  it("is a contract: no rule emits a fact the vocabulary does not hold", () => {
    const all = [
      ...facts,
      ...provenanceRule.derive("vik", { services: [], timers: [] }, "r"),
    ];
    expect(all.map(checkFact).filter((problem) => problem !== null)).toEqual(
      [],
    );
  });
});
