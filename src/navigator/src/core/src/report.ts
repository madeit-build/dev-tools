import type { JoinedView } from "./join";

// The drift report is the probe's deliverable: one screen that answers
// "where do the declarations and the running host disagree?" If this report
// is not worth opening, no amount of web UI on top of it will be either.

const SECTIONS: { kinds: string[]; title: string }[] = [
  { kinds: ["declared-failed", "job-failed"], title: "Failed" },
  { kinds: ["declared-not-loaded"], title: "Declared but not on the host" },
  { kinds: ["declared-inactive"], title: "Declared running, actually stopped" },
  { kinds: ["undeclared-local-unit", "undeclared-nix-unit"], title: "On the host but not declared" },
  { kinds: ["oneshot-no-timer"], title: "Worth knowing" },
];

export function renderReport(view: JoinedView): string {
  const lines: string[] = [];
  const drift = view.findings.filter((f) => f.severity === "drift");
  const healthy = view.services.filter(
    (s) => !view.findings.some((f) => f.nodeId === s.nodeId && f.severity === "drift"),
  ).length;

  lines.push(`Navigator drift report: ${view.host}`);
  lines.push(`  graph generated:    ${view.graphGeneratedAt}`);
  lines.push(`  snapshot captured:  ${view.snapshotCapturedAt}`);
  lines.push(
    `  declared services:  ${view.services.length} (${healthy} with no drift, ` +
      `${view.baseSystemUnits} base-system and ${view.ledgerKnownUnits} ledger-known units also loaded, not listed)`,
  );
  if (view.approximateClassification) {
    lines.push(
      "  note: this snapshot predates resolved paths, so undeclared units were classified " +
        "by their unresolved fragment path; on NixOS the local bucket overstates. " +
        "Re-run the collector for exact buckets.",
    );
  }
  lines.push("");

  if (drift.length === 0) {
    lines.push("No drift. Declared and actual agree.");
  }

  for (const section of SECTIONS) {
    const rows = view.findings.filter((f) => section.kinds.includes(f.kind));
    if (rows.length === 0) continue;
    lines.push(`${section.title}:`);
    for (const f of rows) lines.push(`  ${f.unit} — ${f.detail}`);
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}
