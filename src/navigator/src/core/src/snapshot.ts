import { z } from "zod";

// The snapshot is the live half of the navigator: one host's systemd state,
// captured at a moment, in a shape small enough to ship off the host and
// stable enough to join against orrery's graph.json months later.
//
// Timestamps are ISO 8601 UTC strings or null. systemd's own rendering is
// locale-shaped text; converting at the collector keeps every consumer out
// of the date-parsing business.

export const unitStateSchema = z.object({
  // Base unit name with no suffix: "caddy", "box-doctor-export".
  name: z.string().min(1),
  kind: z.enum(["service", "timer"]),
  loadState: z.string(),
  activeState: z.string(),
  subState: z.string(),
  // systemd's Result for the unit: "success", "exit-code", "signal", ...
  result: z.string(),
  // Where systemd says the unit definition lives. On NixOS this is almost
  // always /etc/systemd/system/<unit>, a symlink into the store, for every
  // unit Nix generates; on a distro it separates local units (/etc) from
  // packaged ones (/usr/lib). On its own it cannot tell local from base.
  fragmentPath: z.string().nullable(),
  // fragmentPath with symlinks resolved, recorded by the collector. This
  // is the path classification should trust: a unit whose resolved path is
  // still /etc/systemd/system is a real hand-placed file, while one that
  // resolves into /nix/store is Nix-generated whether or not the host's
  // own flake declared it. Optional in the schema so snapshots captured
  // before this field existed still parse; the join flags those as
  // approximate instead of pretending the buckets are exact.
  resolvedPath: z.string().nullable().default(null),
  // Services: when the unit last became active.
  activeSinceUtc: z.string().nullable(),
  // Timers: when the timer last fired, and when it fires next.
  lastTriggerUtc: z.string().nullable(),
  nextElapseUtc: z.string().nullable(),
});
export type UnitState = z.infer<typeof unitStateSchema>;

export const snapshotSchema = z.object({
  version: z.literal(1),
  host: z.string().min(1),
  capturedAt: z.string().min(1),
  units: z.array(unitStateSchema),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

export function parseSnapshot(raw: unknown): Snapshot {
  return snapshotSchema.parse(raw);
}

// The slice of orrery's graph.json the join reads. Navigator consumes the
// graph as a data contract, never as a code dependency: orrery's model can
// grow fields freely, and anything beyond this slice is ignored on purpose.
export const graphSliceSchema = z.object({
  version: z.literal(1),
  generatedAt: z.string(),
  flakeRef: z.string(),
  nodes: z.array(
    z.object({
      id: z.string(),
      type: z.string(),
      label: z.string(),
      host: z.string().nullable(),
      attrs: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
    }),
  ),
  ledger: z.array(
    z.object({
      candidate: z.string(),
      host: z.string().nullable(),
    }),
  ),
});
export type GraphSlice = z.infer<typeof graphSliceSchema>;

export function parseGraphSlice(raw: unknown): GraphSlice {
  return graphSliceSchema.parse(raw);
}
