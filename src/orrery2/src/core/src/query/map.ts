import { hostId, parseId, type Fact, type Id, type Predicate } from "../facts";
import type { View } from "./view";

// The picture, decided here and not in the app: which things are drawn at one
// place in the fleet under one lens, how they are joined, and what was left
// out and why. A second door that draws a map asks the same question and
// gets the same answer.

export type Lens = "runtime" | "declaration";
export type Place = { kind: "fleet" } | { kind: "host"; host: string };

// What is drawn beyond the default. Each is off until asked for, because a
// host has hundreds of units and most of them are not what anyone came for.
export interface Shown {
  jobs: boolean;
  targets: boolean;
  ordering: boolean;
  quiet: boolean;
}

export interface MapNode {
  id: Id;
  label: string;
  kind: string;
  // False for a unit another names and nothing in the flake defines.
  defined: boolean;
  detail: string | null;
  count?: number;
}

// hard carries a stop, soft does not, order is sequence only, declared joins
// a unit to the module it comes from.
export type Strength = "hard" | "soft" | "order" | "declared";

export interface MapEdge {
  from: Id;
  to: Id;
  predicate: Predicate;
  strength: Strength;
}

export interface Hidden {
  reason: string;
  count: number;
  toggle: keyof Shown | null;
}

export interface FleetMap {
  nodes: MapNode[];
  edges: MapEdge[];
  hidden: Hidden[];
  notes: string[];
}

const STRENGTH: Partial<Record<Predicate, Strength>> = {
  requires: "hard",
  requisite: "hard",
  "binds-to": "hard",
  "part-of": "hard",
  starts: "hard",
  wants: "soft",
  after: "order",
};

const valueOf = (
  v: View,
  id: Id,
  predicate: Predicate,
): Fact["object"] | undefined =>
  (v.about.get(id) ?? []).find((fact) => fact.predicate === predicate)?.object;

const skippedOn = (v: View, host: string): string[] =>
  (v.about.get(hostId(host)) ?? []).filter((fact) => fact.predicate === "skipped")
                                   .map((fact) => String(fact.object))
                                   .sort();

const byId = (a: { id: Id }, b: { id: Id }): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

function fleet(v: View): FleetMap {
  const units = new Map<string, number>();
  for (const fact of v.facts) {
    if (fact.predicate !== "on") continue;
    const host = parseId(fact.object as Id).name;
    units.set(host, (units.get(host) ?? 0) + 1);
  }
  const nodes = v.facts
    .filter((fact) => fact.predicate === "is" && fact.object === "host")
    .map((fact): MapNode => {
      const name = parseId(fact.subject).name;
      const skipped = skippedOn(v, name);
      return {
        id: fact.subject,
        label: name,
        kind: "host",
        defined: true,
        detail:
          skipped.length === 0 ? null : `incomplete: ${skipped.join("; ")}`,
        count: units.get(name) ?? 0,
      };
    })
    .sort(byId);
  return { nodes, edges: [], hidden: [], notes: [] };
}

function host(v: View, name: string, lens: Lens, shown: Shown): FleetMap {
  const here = hostId(name);
  const all = (v.pointingAt.get(here) ?? []).filter((fact) => fact.predicate === "on")
                                            .map((fact) => fact.subject);
  const kind = (id: Id): string => String(valueOf(v, id, "is") ?? "unit");
  const isJob = (id: Id): boolean =>
    kind(id) === "service" && valueOf(v, id, "lifecycle") === "oneshot";
  const isScaffold = (id: Id): boolean =>
    kind(id) === "target" || kind(id) === "socket";

  // By kind first. A timer has no life of its own on a map: it is drawn
  // beside whatever it starts, and hidden with it.
  const passes = (id: Id): boolean =>
    (shown.jobs || !isJob(id)) && (shown.targets || !isScaffold(id));
  const started = (timer: Id): Id | undefined =>
    valueOf(v, timer, "starts") as Id | undefined;
  const candidates = new Set(
    all.filter((id) => {
      if (kind(id) !== "timer") return passes(id);
      const target = started(id);
      return target !== undefined && all.includes(target) && passes(target);
    }),
  );

  const onThisHost = (id: Id): boolean => parseId(id).host === name;
  const edges: MapEdge[] = [];
  for (const from of candidates) {
    for (const fact of v.about.get(from) ?? []) {
      const strength = STRENGTH[fact.predicate];
      if (strength === undefined || (strength === "order" && !shown.ordering))
        continue;
      const to = fact.object as Id;
      // A unit nothing defines is drawn, marked. One that is defined and
      // filtered out by kind takes its edges with it.
      const drawable = candidates.has(to)
                       || (onThisHost(to) && !all.includes(to) && strength !== "order");
      if (drawable)
        edges.push({ from, to, predicate: fact.predicate, strength });
    }
  }

  // Quiet: joined to nothing else that is drawn. Sequence alone does not count.
  const joined = new Set<Id>();
  for (const edge of edges) {
    if (edge.strength === "order") continue;
    joined.add(edge.from).add(edge.to);
  }
  const quiet = [...candidates].filter((id) => !joined.has(id));
  const drawn = new Set<Id>([...joined, ...(shown.quiet ? quiet : [])]);
  const kept = edges.filter(
    (edge) => drawn.has(edge.from) && drawn.has(edge.to),
  );

  const nodes: MapNode[] = [...drawn].map((id) => {
    const isDefined = all.includes(id);
    const detail = isDefined
      ? (valueOf(v, id, kind(id) === "timer" ? "schedule" : "description")
        ?? null)
      : "not defined in this flake";
    return {
      id,
      label: parseId(id).name,
      kind: isDefined ? kind(id) : "unit",
      defined: isDefined,
      detail: detail === null ? null : String(detail),
    };
  });

  const count = (hiddenIds: Id[]): number => hiddenIds.length;
  const hidden: Hidden[] = [
    {
      reason: "jobs that run once and exit",
      count: shown.jobs ? 0 : count(all.filter(isJob)),
      toggle: "jobs" as const,
    },
    {
      reason: "targets and sockets",
      count: shown.targets ? 0 : count(all.filter(isScaffold)),
      toggle: "targets" as const,
    },
    {
      reason: "units nothing here depends on and that depend on nothing here",
      count: shown.quiet ? 0 : quiet.length,
      toggle: "quiet" as const,
    },
  ].filter((entry) => entry.count > 0);

  if (lens === "runtime")
    return {
      nodes: nodes.sort(byId),
      edges: sorted(kept),
      hidden,
      notes: skippedOn(v, name),
    };

  // Declaration: the same units, and what code put each one there.
  const declared: MapEdge[] = [];
  const modules = new Map<Id, MapNode>();
  for (const id of drawn) {
    for (const fact of v.about.get(id) ?? []) {
      if (fact.predicate !== "declared-in") continue;
      const module = fact.object as Id;
      const outside = valueOf(v, module, "is") === "input module";
      const path = parseId(module).name;
      modules.set(module, {
        id: module,
        label: outside ? path.replace(/^input\//, "") : path,
        kind: outside ? "input module" : "module",
        defined: true,
        detail: outside ? "from an input, not this flake" : null,
      });
      declared.push({
        from: id,
        to: module,
        predicate: "declared-in",
        strength: "declared",
      });
    }
  }
  return {
    nodes: [...nodes, ...modules.values()].sort(byId),
    edges: sorted(declared),
    hidden,
    notes: skippedOn(v, name),
  };
}

function sorted(edges: MapEdge[]): MapEdge[] {
  const key = (edge: MapEdge): string =>
    `${edge.from}\u0000${edge.to}\u0000${edge.predicate}`;
  const once = new Map(edges.map((edge) => [key(edge), edge]));
  return [...once.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
                            .map(([, edge]) => edge);
}

export function mapOf(
  v: View,
  place: Place,
  lens: Lens,
  shown: Shown,
): FleetMap {
  return place.kind === "fleet" ? fleet(v) : host(v, place.host, lens, shown);
}
