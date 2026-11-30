import type { GraphSlice, Snapshot, UnitState } from "./snapshot";

// The join is the whole tool: orrery's declared graph on one side, one
// host's live snapshot on the other, keyed by the service node id orrery
// already minted (service:<host>/<unit>). Neither side is edited. What
// falls out is an overlay (live state per declared service) and a list of
// findings, which are the places declared and actual disagree.

export type FindingKind =
  | "declared-not-loaded"
  | "declared-failed"
  | "declared-inactive"
  | "job-failed"
  | "oneshot-no-timer"
  | "undeclared-local-unit";

export interface Finding {
  kind: FindingKind;
  // drift: the two views of the world disagree and someone should look.
  // info: worth knowing, probably fine (a oneshot may be socket-activated,
  // path-activated, or run by hand; the graph cannot say which).
  severity: "drift" | "info";
  nodeId: string | null;
  unit: string;
  detail: string;
}

export interface ServiceLiveState {
  nodeId: string;
  unit: string;
  lifecycle: string;
  service: UnitState | null;
  timer: UnitState | null;
}

export interface JoinedView {
  version: 1;
  host: string;
  graphGeneratedAt: string;
  snapshotCapturedAt: string;
  services: ServiceLiveState[];
  findings: Finding[];
  // Loaded units the graph does not declare whose definitions come from the
  // base system rather than the host's own configuration. Counted, never
  // listed: flagging dbus as drift would train the reader to ignore drift.
  baseSystemUnits: number;
}

const LOCAL_FRAGMENT_PREFIX = "/etc/systemd/system/";

export function joinGraphAndSnapshot(graph: GraphSlice, snapshot: Snapshot): JoinedView {
  const findings: Finding[] = [];
  const services: ServiceLiveState[] = [];

  const byKey = new Map<string, UnitState>();
  for (const u of snapshot.units) byKey.set(`${u.kind}:${u.name}`, u);

  const declared = graph.nodes.filter(
    (n) => n.type === "service" && n.host === snapshot.host,
  );
  const declaredNames = new Set(declared.map((n) => n.label));
  const droppedCandidates = new Set(
    graph.ledger.filter((d) => d.host === snapshot.host).map((d) => d.candidate),
  );

  for (const node of declared) {
    const unit = node.label;
    const lifecycle = typeof node.attrs.lifecycle === "string" ? node.attrs.lifecycle : "unknown";
    const service = byKey.get(`service:${unit}`) ?? null;
    const timer = byKey.get(`timer:${unit}`) ?? null;
    services.push({ nodeId: node.id, unit, lifecycle, service, timer });

    if (!service) {
      findings.push({
        kind: "declared-not-loaded",
        severity: "drift",
        nodeId: node.id,
        unit,
        detail:
          "declared in the graph but absent from the host's systemd view; " +
          "the booted generation may predate the evaluated configuration",
      });
      continue;
    }

    if (service.activeState === "failed") {
      findings.push({
        kind: "declared-failed",
        severity: "drift",
        nodeId: node.id,
        unit,
        detail: `unit is in failed state (result: ${service.result})`,
      });
      continue;
    }

    if (lifecycle === "running" && service.activeState !== "active") {
      findings.push({
        kind: "declared-inactive",
        severity: "drift",
        nodeId: node.id,
        unit,
        detail: `declared as long-running but systemd reports ${service.activeState}/${service.subState}`,
      });
    }

    if (
      lifecycle === "oneshot" &&
      service.activeState !== "active" &&
      service.result !== "success"
    ) {
      findings.push({
        kind: "job-failed",
        severity: "drift",
        nodeId: node.id,
        unit,
        detail: `last run finished with result: ${service.result}`,
      });
    }

    if (lifecycle === "oneshot" && !timer) {
      findings.push({
        kind: "oneshot-no-timer",
        severity: "info",
        nodeId: node.id,
        unit,
        detail:
          "no timer for this job in the snapshot; it may be socket-activated, " +
          "path-activated, chained from another unit, or run by hand",
      });
    }
  }

  let baseSystemUnits = 0;
  for (const u of snapshot.units) {
    if (u.kind !== "service" || u.loadState !== "loaded") continue;
    if (declaredNames.has(u.name)) continue;
    if (u.fragmentPath?.startsWith(LOCAL_FRAGMENT_PREFIX)) {
      findings.push({
        kind: "undeclared-local-unit",
        severity: "drift",
        nodeId: null,
        unit: u.name,
        detail: droppedCandidates.has(u.name)
          ? "running on the host from its own configuration, and present in the graph's drop ledger: orrery saw this unit and set it aside"
          : "running on the host from its own configuration but absent from the graph; declared somewhere the flake evaluation does not reach",
      });
    } else {
      baseSystemUnits += 1;
    }
  }

  services.sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  findings.sort(
    (a, b) =>
      a.severity.localeCompare(b.severity) || a.unit.localeCompare(b.unit),
  );

  return {
    version: 1,
    host: snapshot.host,
    graphGeneratedAt: graph.generatedAt,
    snapshotCapturedAt: snapshot.capturedAt,
    services,
    findings,
    baseSystemUnits,
  };
}
