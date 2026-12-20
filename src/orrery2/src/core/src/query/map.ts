import { hostId, parseId, type Fact, type Id, type Predicate } from "../facts";
import type { Change, Comparison } from "./compare";
import { healthOf, type Status } from "./health";
import type { View } from "./view";

// The picture, decided here and not in the app: which things are drawn at one
// place in the fleet under one lens, how they are joined, and what was left
// out and why. A second door that draws a map asks the same question and
// gets the same answer.

export type Lens = "runtime" | "declaration" | "health" | "deploy";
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
  // Under the health lens only. Null is "no check is about this", which is
  // not the same as fine. The worst of its checks, whether any link from
  // check to unit is a guess, and the oldest moment it rests on.
  // Under the deploy lens only. Null is "the switch does not touch this".
  change?: Pick<Change, "effect" | "changed" | "through" | "comesBack"> | null;
  health?: {
    status: Status;
    inferred: boolean;
    at: string;
    checks: number;
  } | null;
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
  // Whether these are units the flake defines, each of which is either drawn
  // or counted here exactly once, or units it only names.
  counts: "defined" | "undefined";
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
    // A check is on a host too, and is not a unit.
    if (fact.predicate !== "on" || parseId(fact.subject).kind !== "unit")
      continue;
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

// What the health lens has to say that no unit on the map can.
function healthNotes(v: View, host: string): string[] {
  const checks = (v.pointingAt.get(hostId(host)) ?? [])
    .filter(
      (fact) =>
        fact.predicate === "on" && parseId(fact.subject).kind === "check",
    )
    .map((fact) => fact.subject);
  if (checks.length === 0)
    return [
      `no doctor run for ${host} is loaded, so nothing here has a health; export with --health ${host}=<sink file>`,
    ];
  const loose = checks.filter((check) => {
    const facts = v.about.get(check) ?? [];
    const status = facts.find((fact) => fact.predicate === "health")?.object;
    return (
      status !== undefined
      && status !== "ok"
      && !facts.some((fact) => fact.predicate === "checks")
    );
  }).length;
  if (loose === 0) return [];
  return [
    loose === 1
      ? `1 failing or warning check is about no unit orrery could match; why-red ${host} lists it`
      : `${loose} failing or warning checks are about no unit orrery could match; why-red ${host} lists them`,
  ];
}

const HARD: ReadonlySet<Predicate> = new Set([
  "requires",
  "requisite",
  "binds-to",
  "part-of",
]);

// Kinds that run a program: systemd services, and launchd's two.
const RUNS: ReadonlySet<string> = new Set(["service", "agent", "daemon"]);

function host(
  v: View,
  name: string,
  lens: Lens,
  shown: Shown,
  pinned?: Id,
  comparison?: Pick<Comparison, "rows" | "notes" | "compared">,
): FleetMap {
  const here = hostId(name);
  const all = new Set(
    (v.pointingAt.get(here) ?? [])
      .filter(
        (fact) =>
          fact.predicate === "on" && parseId(fact.subject).kind === "unit",
      )
      .map((fact) => fact.subject),
  );
  const kind = (id: Id): string => String(valueOf(v, id, "is") ?? "unit");
  const isTimer = (id: Id): boolean => kind(id) === "timer";
  const isJob = (id: Id): boolean =>
    RUNS.has(kind(id)) && valueOf(v, id, "lifecycle") === "oneshot";
  const isScaffold = (id: Id): boolean =>
    kind(id) === "target" || kind(id) === "socket";
  const pin = pinned !== undefined && all.has(pinned) ? pinned : undefined;
  // Drawn whatever the switches say: what is selected, and under the health
  // lens anything failing or warning, which is what the lens is for.
  const held = new Set<Id>(pin === undefined ? [] : [pin]);
  const health = new Map<Id, NonNullable<MapNode["health"]>>();
  if (lens === "health") {
    for (const unit of all) {
      const { status, checks } = healthOf(v, unit);
      if (status === null) continue;
      health.set(unit, {
        status,
        inferred: checks.some((row) => row.inferred),
        at: checks.map((row) => row.at).sort()[0] ?? "",
        checks: checks.length,
      });
      if (status !== "ok") held.add(unit);
    }
  }

  // Under the deploy lens: what a switch would do to each unit, and every
  // unit it touches is drawn, since those are what the lens is for.
  const change = new Map<Id, NonNullable<MapNode["change"]>>();
  const removed: string[] = [];
  // A host the comparison did not look at has no "untouched" to show.
  const compared = lens === "deploy"
                   && comparison !== undefined
                   && comparison.compared.includes(name);
  if (compared) {
    for (const row of comparison?.rows ?? []) {
      if (parseId(row.unit).host !== name) continue;
      if (!all.has(row.unit)) {
        removed.push(parseId(row.unit).name);
        continue;
      }
      change.set(row.unit, {
        effect: row.effect,
        changed: row.changed,
        through: row.through,
        comesBack: row.comesBack,
      });
      held.add(row.unit);
    }
  }

  // By kind first, timers aside.
  const candidates = new Set(
    [...all].filter(
      (id) => !isTimer(id)
              && (shown.jobs || !isJob(id))
              && (shown.targets || !isScaffold(id)),
    ),
  );
  // What is selected is always drawn, whatever the switches say: a selection
  // that is not on the map is disorienting.
  for (const unit of held) candidates.add(unit);

  // Then by need. Whatever a drawn unit hard-requires is drawn too, whatever
  // its kind and all the way down: a running service that requires a one-shot
  // schema job is exactly the chain that explains a stop, and hiding the job
  // would hide the explanation.
  const close = (): void => {
    const queue = [...candidates];
    for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
      for (const fact of v.about.get(at) ?? []) {
        const needed = fact.object as Id;
        if (
          HARD.has(fact.predicate)
          && all.has(needed)
          && !candidates.has(needed)
        ) {
          candidates.add(needed);
          queue.push(needed);
        }
      }
    }
  };
  close();

  // A timer is drawn beside what it starts. One that starts nothing the flake
  // defines has nothing to stand beside, so it follows the jobs switch.
  for (const timer of all) {
    if (!isTimer(timer)) continue;
    const target = valueOf(v, timer, "starts") as Id | undefined;
    const beside = target !== undefined && all.has(target);
    if (beside ? candidates.has(target) : shown.jobs) candidates.add(timer);
  }
  close();

  const edges: MapEdge[] = [];
  // Named by a drawn unit and left out: a mount or target the flake does not
  // define, and a unit on another host. Each is counted or said.
  const scaffoldLeftOut = new Set<Id>();
  const elsewhere: string[] = [];
  for (const from of candidates) {
    for (const fact of v.about.get(from) ?? []) {
      const strength = STRENGTH[fact.predicate];
      if (strength === undefined || (strength === "order" && !shown.ordering))
        continue;
      const to = fact.object as Id;
      if (candidates.has(to)) {
        edges.push({ from, to, predicate: fact.predicate, strength });
        continue;
      }
      if (strength === "order" || all.has(to)) continue;
      const target = parseId(to);
      if (target.host !== name) {
        elsewhere.push(
          `${parseId(from).name} ${fact.predicate} ${target.host}/${target.name}`,
        );
      } else if (shown.targets || target.name.endsWith(".service")) {
        edges.push({ from, to, predicate: fact.predicate, strength });
      } else {
        scaffoldLeftOut.add(to);
      }
    }
  }

  // Quiet: joined to nothing else that is drawn. Sequence alone does not count.
  const joined = new Set<Id>();
  for (const edge of edges) {
    if (edge.strength === "order") continue;
    joined.add(edge.from).add(edge.to);
  }
  const quiet = new Set(
    [...candidates].filter((id) => !joined.has(id) && !held.has(id)),
  );
  // Leaving out what stands alone only helps beside what is connected. On a
  // host where nothing is, a Mac's launchd jobs for one, it would leave an
  // empty map.
  // Read from the facts, never from what is drawn, so no switch or selection
  // changes it: turning jobs on must not make a drawn unit vanish.
  // Only a tie between two of the units drawn by default counts. One to a
  // job, a target or another host draws no line here until a switch is on.
  const plain = (id: Id): boolean =>
    all.has(id) && !isTimer(id) && !isJob(id) && !isScaffold(id);
  const tied = (fact: Fact): boolean => (STRENGTH[fact.predicate] ?? "order") !== "order"
                                        && plain(fact.subject)
                                        && plain(fact.object as Id);
  const alone = ![...all].some((id) => (v.about.get(id) ?? []).some(tied));
  const drawn = new Set<Id>([
    ...joined,
    ...(shown.quiet || alone ? quiet : []),
    ...held,
  ]);
  const kept = edges.filter(
    (edge) => drawn.has(edge.from) && drawn.has(edge.to),
  );

  const nodes: MapNode[] = [...drawn].map((id) => {
    const isDefined = all.has(id);
    const detail = isDefined
      ? ((isTimer(id) ? null : valueOf(v, id, "description")) ?? valueOf(v, id, "schedule")
                                                              ?? null)
      : "not defined in this flake; systemd or a package provides it";
    return {
      id,
      label: parseId(id).name,
      kind: isDefined ? kind(id) : "unit",
      defined: isDefined,
      detail: detail === null ? null : String(detail),
      ...(lens === "health" ? { health: health.get(id) ?? null } : {}),
      ...(compared ? { change: change.get(id) ?? null } : {}),
    };
  });

  // Every unit the flake defines here is drawn, or counted once under the
  // reason it was left out. That is the whole of "nothing dropped silently".
  const left = { jobs: 0, targets: 0, quiet: 0 };
  for (const id of all) {
    if (drawn.has(id)) continue;
    if (quiet.has(id)) left.quiet += 1;
    else if (isScaffold(id)) left.targets += 1;
    else left.jobs += 1;
  }
  const hidden: Hidden[] = [
    {
      reason: "jobs that run once, and timers",
      count: left.jobs,
      toggle: "jobs" as const,
      counts: "defined" as const,
    },
    {
      reason: "targets and sockets",
      count: left.targets,
      toggle: "targets" as const,
      counts: "defined" as const,
    },
    {
      reason: "mounts and targets that systemd or a package provides",
      count: scaffoldLeftOut.size,
      toggle: "targets" as const,
      counts: "undefined" as const,
    },
    {
      reason: "units nothing here depends on and that depend on nothing here",
      count: left.quiet,
      toggle: "quiet" as const,
      counts: "defined" as const,
    },
  ].filter((entry) => entry.count > 0);

  const far = [...new Set(elsewhere)].sort();
  const notes = [
    ...skippedOn(v, name).map((skip) => `incomplete: ${skip}`),
    ...(far.length === 0
      ? []
      : [
          far.length === 1
            ? `1 relation points at a unit on another host and is not drawn: ${far[0]}`
            : `${far.length} relations point at units on other hosts and are not drawn: ${far.join("; ")}`,
        ]),
  ];

  if (lens === "deploy") {
    const gone = removed.sort();
    // The comparison's own words come along: its caveat, and for a host it
    // did not compare, why not.
    const about = (comparison?.notes ?? []).filter((note) =>
      compared
        ? !/ (is not compared|is only in the) /.test(note)
        : note.startsWith(`${name} `),
    );
    const said =
      comparison === undefined
        ? ["no comparison is loaded; export with --against <rev>"]
        : gone.length === 0
          ? about
          : [
              ...about,
              `${gone.length} ${gone.length === 1 ? "unit stops and is removed, and is" : "units stop and are removed, and are"} not on this map of the new revision: ${gone.join(", ")}`,
            ];
    return {
      nodes: nodes.sort(byId),
      edges: sorted(kept),
      hidden,
      notes: [...notes, ...said],
    };
  }
  if (lens === "health")
    return {
      nodes: nodes.sort(byId),
      edges: sorted(kept),
      hidden,
      notes: [...notes, ...healthNotes(v, name)],
    };
  if (lens === "runtime")
    return { nodes: nodes.sort(byId), edges: sorted(kept), hidden, notes };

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
    notes,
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
  pinned?: Id,
  // For the deploy lens: what `compare` said about the switch being drawn.
  comparison?: Pick<Comparison, "rows" | "notes" | "compared">,
): FleetMap {
  return place.kind === "fleet"
    ? fleet(v)
    : host(v, place.host, lens, shown, pinned, comparison);
}
