import { describe, expect, it } from "vitest";
import { checkId, hostId, unitId, type Fact, type Predicate } from "../facts";
import { inferChecks, readSink } from "../observe";
import { dark, healthOf, view, whyRed } from "./index";

const AT = "2026-12-20T01:00:00.000Z";
const src = { kind: "declared", rev: "r1" } as const;
const u = (name: string) => unitId("vik", `${name}.service`);
const unit = (
  name: string,
  needs: string[] = [],
  how: Predicate = "requires",
): Fact[] => [
  { subject: u(name), predicate: "is", object: "service", source: src },
  { subject: u(name), predicate: "on", object: hostId("vik"), source: src },
  ...needs.map((need): Fact => ({
    subject: u(need).replace(need, name),
    predicate: how,
    object: u(need),
    source: src,
  })),
];
const DECLARED: Fact[] = [
  { subject: hostId("vik"), predicate: "is", object: "host", source: src },
  ...unit("postgresql"),
  ...unit("bus-schema", ["postgresql"]),
  ...unit("bus-drain", ["bus-schema"]),
  ...unit("fleet-subscribe", ["bus-schema"]),
  ...unit("triage", ["bus-schema"]),
  ...unit("caddy"),
  ...unit("grafana", ["caddy"], "wants"),
  ...unit("quiet-one"),
];
const withSink = (rows: string[], extra: Fact[] = []) => {
  const seen = readSink(
    rows.join("\n") + "\n__complete__\t__complete__\tok\n",
    "vik",
    AT,
  ).facts;
  return view([
    ...DECLARED,
    ...seen,
    ...inferChecks(view(DECLARED), seen, "r1"),
    ...extra,
  ]);
};

describe("the health of a unit", () => {
  it("is the worst of the checks about it, each saying it was matched by name and when", () => {
    const v = withSink([
      "bus\tbus-drain is active\tok",
      "bus\tbus-drain lag\tfail",
      "web\tcaddy config\twarn",
    ]);
    expect(healthOf(v, u("bus-drain"))).toEqual({
      status: "fail",
      checks: [
        {
          check: checkId("vik", "bus", "bus-drain is active"),
          status: "ok",
          inferred: true,
          at: AT,
        },
        {
          check: checkId("vik", "bus", "bus-drain lag"),
          status: "fail",
          inferred: true,
          at: AT,
        },
      ],
    });
    expect(healthOf(v, u("caddy")).status).toBe("warn");
  });

  it("is unknown, not fine, when no check is about it", () => {
    expect(
      healthOf(withSink(["bus\tbus-drain lag\tfail"]), u("quiet-one")),
    ).toEqual({ status: null, checks: [] });
  });
});

describe("why a host is red", () => {
  it("groups failing checks under the nearest thing they all need", () => {
    const answer = whyRed(
      withSink([
        "bus\tbus-drain lag\tfail",
        "fleet\tfleet-subscribe is active\tfail",
        "net\ttriage is active\twarn",
        "web\tcaddy config\tok",
      ]),
      "vik",
    );
    expect(answer.rows).toEqual([
      {
        shared: u("bus-schema"),
        section: null,
        sharedStatus: null,
        checks: [
          {
            check: checkId("vik", "bus", "bus-drain lag"),
            status: "fail",
            about: [u("bus-drain")],
          },
          {
            check: checkId("vik", "fleet", "fleet-subscribe is active"),
            status: "fail",
            about: [u("fleet-subscribe")],
          },
          {
            check: checkId("vik", "net", "triage is active"),
            status: "warn",
            about: [u("triage")],
          },
        ],
      },
    ]);
    expect(
      answer.because.some(
        (fact) =>
          fact.predicate === "requires" && fact.object === u("bus-schema"),
      ),
    ).toBe(true);
    expect(answer.because.some((fact) => fact.predicate === "checks")).toBe(
      true,
    );
  });

  it("names the unit itself when a check stands alone, and says what the shared unit's own checks report", () => {
    const answer = whyRed(
      withSink([
        "bus\tbus-drain lag\tfail",
        "web\tcaddy config\tfail",
        "db\tbus-schema applied\tfail",
        "x\tfleet-subscribe up\tfail",
      ]),
      "vik",
    );
    expect(
      answer.rows.map((row) => [
        row.shared,
        row.sharedStatus,
        row.checks.length,
      ]),
    ).toEqual([
      [u("bus-schema"), "fail", 3],
      [u("caddy"), "fail", 1],
    ]);
  });

  it("does not blame a dependency that a passing check also rests on", () => {
    // On vik's real run two red checks shared Postgres, and so did forty green ones.
    const answer = whyRed(
      withSink([
        "bus\tbus-drain lag\tfail",
        "fleet\tfleet-subscribe is active\tfail",
        "net\ttriage is active\tok",
      ]),
      "vik",
    );
    expect(answer.rows.map((row) => [row.shared, row.checks.length])).toEqual([
      [u("bus-drain"), 1],
      [u("fleet-subscribe"), 1],
    ]);
    expect(answer.notes).toContain(
      "a dependency that a passing check also rests on is not offered as shared",
    );
  });

  it("still names a unit whose own checks are mixed", () => {
    const answer = whyRed(
      withSink(["bus\tbus-drain lag\tfail", "bus\tbus-drain is active\tok"]),
      "vik",
    );
    expect(answer.rows.map((row) => row.shared)).toEqual([u("bus-drain")]);
  });

  it("does not follow a relation that carries no stop", () => {
    const answer = whyRed(
      withSink(["a\tgrafana renders\tfail", "b\tcaddy config\tfail"]),
      "vik",
    );
    expect(answer.rows.map((row) => row.shared)).toEqual([
      u("caddy"),
      u("grafana"),
    ]);
  });

  it("keeps failing checks about no unit we know, last, under the doctor's own sections", () => {
    const answer = whyRed(
      withSink([
        "gpu\ttemperature under limit\tfail",
        "bus\tbus-drain lag\tfail",
        "shadow\tmoments degraded\twarn",
        "shadow\tdecisions endpoint\tfail",
        "gpu\tfan spins\tok",
      ]),
      "vik",
    );
    expect(
      answer.rows.map((row) => [row.shared, row.section, row.checks.length]),
    ).toEqual([
      [u("bus-drain"), null, 1],
      [null, "shadow", 2],
      [null, "gpu", 1],
    ]);
    expect(answer.rows.at(-1)).toEqual({
      shared: null,
      section: "gpu",
      sharedStatus: null,
      checks: [
        {
          check: checkId("vik", "gpu", "temperature under limit"),
          status: "fail",
          about: [],
        },
      ],
    });
  });

  it("says a grouping is not a diagnosis, and how to load a run when there is none", () => {
    expect(
      whyRed(withSink(["bus\tbus-drain lag\tfail"]), "vik").notes,
    ).toContain(
      "a shared dependency is where to look first, not a diagnosis; which unit a check is about is matched by name",
    );
    expect(whyRed(view(DECLARED), "vik")).toEqual({
      rows: [],
      because: [],
      notes: [
        "no doctor run for vik is loaded; pass --health vik=<sink file>, or --health-url <Prometheus>",
      ],
    });
    expect(whyRed(withSink(["web\tcaddy config\tok"]), "vik").notes).toEqual([
      "nothing is failing or warning on vik in this run",
    ]);
    expect(whyRed(view(DECLARED), "nowhere").notes).toEqual([
      "no host named nowhere in this snapshot",
    ]);
  });

  it("passes on that the run did not finish", () => {
    const seen = readSink("bus\tbus-drain lag\tfail\n", "vik", AT).facts;
    const v = view([
      ...DECLARED,
      ...seen,
      ...inferChecks(view(DECLARED), seen, "r1"),
    ]);
    expect(whyRed(v, "vik").notes).toContain(
      "incomplete: doctor: the run did not finish",
    );
  });
});

describe("what nothing watches", () => {
  it("lists units no check is about and no note mentions", () => {
    const note: Fact = {
      subject: u("quiet-one"),
      predicate: "note",
      object: "left alone on purpose",
      source: { kind: "noted", by: "m", at: AT },
    };
    const v = withSink(
      ["bus\tbus-drain lag\tok", "web\tcaddy config\tok"],
      [note],
    );
    expect(dark(v, "vik").rows.map((row) => row.unit)).toEqual([
      u("bus-schema"),
      u("fleet-subscribe"),
      u("grafana"),
      u("postgresql"),
      u("triage"),
    ]);
  });
});
