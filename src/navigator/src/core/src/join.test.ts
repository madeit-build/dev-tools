import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseGraphSlice, parseSnapshot } from "./snapshot";
import { joinGraphAndSnapshot, type Finding } from "./join";
import { renderReport } from "./report";

// The graph fixture is real fleet data: orrery's pipeline replayed over its
// own committed box captures (see fixtures/README.md). The snapshot fixture
// is synthetic and partial by design: it plants one case of every finding
// kind against real declared services, plus one case of every undeclared
// classification bucket (hand-placed file, Nix-store unit, drop-ledger
// unit, distro unit, template instance), so most declared services
// correctly report as not-loaded. Assertions therefore target the planted
// cases, not global counts.
const fixtures = resolve(__dirname, "../../../fixtures");
const graph = parseGraphSlice(
  JSON.parse(readFileSync(resolve(fixtures, "graph.fixture.json"), "utf8")),
);
const snapshot = parseSnapshot(
  JSON.parse(readFileSync(resolve(fixtures, "snapshot.fixture.json"), "utf8")),
);
const view = joinGraphAndSnapshot(graph, snapshot);

const finding = (kind: Finding["kind"], unit: string) =>
  view.findings.find((f) => f.kind === kind && f.unit === unit);

describe("join against the real box graph", () => {
  it("joins every declared box service", () => {
    const declared = graph.nodes.filter(
      (n) => n.type === "service" && n.host === "box",
    );
    expect(view.services.length).toBe(declared.length);
    expect(view.services.length).toBeGreaterThan(50);
  });

  it("leaves a healthy declared service alone", () => {
    expect(view.findings.some((f) => f.unit === "caddy")).toBe(false);
    const caddy = view.services.find((s) => s.unit === "caddy");
    expect(caddy?.service?.activeState).toBe("active");
  });

  it("flags a declared service missing from the snapshot as not loaded", () => {
    expect(finding("declared-not-loaded", "ollama")).toBeDefined();
  });

  it("flags a failed declared service", () => {
    expect(finding("declared-failed", "postgresql")).toBeDefined();
  });

  it("flags a long-running service that is stopped", () => {
    expect(finding("declared-inactive", "open-webui")).toBeDefined();
  });

  it("flags a oneshot whose last run failed, using its timer as context", () => {
    const f = finding("job-failed", "box-doctor-export");
    expect(f).toBeDefined();
    const state = view.services.find((s) => s.unit === "box-doctor-export");
    expect(state?.timer?.lastTriggerUtc).toBe("2026-11-30T09:10:04Z");
  });

  it("notes a oneshot with no timer as information, not drift", () => {
    const f = finding("oneshot-no-timer", "box-dns-publish");
    expect(f?.severity).toBe("info");
  });

  it("flags a hand-placed local unit the graph does not declare", () => {
    expect(finding("undeclared-local-unit", "matt-tinkering")).toBeDefined();
  });

  it("flags a Nix-store unit the graph never saw as its own kind of drift", () => {
    expect(finding("undeclared-nix-unit", "talus-proxy")).toBeDefined();
  });

  it("counts drop-ledger units as known instead of flagging them", () => {
    expect(view.findings.some((f) => f.unit === "ModemManager")).toBe(false);
    expect(view.findings.some((f) => f.unit === "nix-daemon")).toBe(false);
    expect(view.ledgerKnownUnits).toBeGreaterThanOrEqual(2);
  });

  it("counts distro and template units as base system, never findings", () => {
    expect(view.findings.some((f) => f.unit === "cron")).toBe(false);
    expect(view.findings.some((f) => f.unit === "user@1000")).toBe(false);
    expect(view.baseSystemUnits).toBeGreaterThanOrEqual(2);
  });

  it("trusts the buckets when the snapshot carries resolved paths", () => {
    expect(view.approximateClassification).toBe(false);
  });
});

describe("report", () => {
  it("renders the planted failures under their sections", () => {
    const text = renderReport(view);
    expect(text).toContain("Navigator drift report: box");
    expect(text).toContain("Failed:");
    expect(text).toContain("postgresql");
    expect(text).toContain("On the host but not declared:");
  });
});

describe("snapshot parsing", () => {
  it("rejects a snapshot from a future schema version", () => {
    expect(() => parseSnapshot({ ...snapshot, version: 2 })).toThrow();
  });

  it("rejects a graph from a future schema version", () => {
    expect(() => parseGraphSlice({ ...graph, version: 2 })).toThrow();
  });
});
