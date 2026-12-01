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
  | "undeclared-local-unit"
  | "undeclared-nix-unit";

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
  // Loaded units the graph does not declare that are not drift: template
  // instances, transient /run units, and distro-packaged units. Counted,
  // never listed: flagging dbus as drift would train the reader to ignore
  // drift.
  baseSystemUnits: number;
  // Loaded units the graph does not declare but its drop ledger names:
  // orrery evaluated them and set them aside on purpose. Known, not drift.
  ledgerKnownUnits: number;
  // True when the snapshot predates resolved paths, so undeclared units
  // were classified by their unresolved fragment path. On NixOS that
  // lumps Nix-generated units in with hand-placed ones, and the report
  // says so rather than presenting the buckets as exact.
  approximateClassification: boolean;
}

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

  // Undeclared units, classified by where their definition actually lives
  // once symlinks are resolved. The unresolved fragment path cannot do
  // this job on NixOS, where every Nix-generated unit sits behind an
  // /etc/systemd/system symlink: the first real run flagged 82 units as
  // hand-placed local drift, almost none of which were.
  let baseSystemUnits = 0;
  let ledgerKnownUnits = 0;
  let approximateClassification = false;
  for (const u of snapshot.units) {
    if (u.kind !== "service" || u.loadState !== "loaded") continue;
    if (declaredNames.has(u.name)) continue;
    if (u.resolvedPath == null && u.fragmentPath != null) {
      approximateClassification = true;
    }
    const resolved = u.resolvedPath ?? u.fragmentPath;

    // Template instances (user@1000, modprobe@foo) are systemd mechanics,
    // not configuration anyone declared or failed to declare.
    if (u.name.includes("@")) {
      baseSystemUnits += 1;
      continue;
    }
    // Still under /etc after resolution: a real file someone placed by
    // hand, outside every package and every flake. The loudest drift.
    if (resolved?.startsWith("/etc/systemd/system/")) {
      findings.push({
        kind: "undeclared-local-unit",
        severity: "drift",
        nodeId: null,
        unit: u.name,
        detail:
          "running on the host from a hand-placed unit file, absent from the graph; " +
          "declared nowhere the flake evaluation can see",
      });
      continue;
    }
    // Orrery evaluated this unit and set it aside on purpose.
    if (droppedCandidates.has(u.name)) {
      ledgerKnownUnits += 1;
      continue;
    }
    // Nix-generated, running, and never even a candidate in the graph:
    // pulled in by a module the projections do not enumerate, or added
    // since the graph was generated.
    if (resolved?.startsWith("/nix/store/")) {
      findings.push({
        kind: "undeclared-nix-unit",
        severity: "drift",
        nodeId: null,
        unit: u.name,
        detail:
          "running on the host from the Nix store but absent from the graph; " +
          "declared by a module the evaluation did not draw, or added since the graph was generated",
      });
      continue;
    }
    // Distro-packaged and transient units: the base system being itself.
    baseSystemUnits += 1;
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
    ledgerKnownUnits,
    approximateClassification,
  };
}
