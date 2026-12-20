import type { Fact, Id, Predicate } from "../facts";
import { defined, gap, short, type Answer, type View } from "./view";

// The relations that carry a stop from one unit to another. `wants` and
// `after` never do: that difference is the reason this tool was rebuilt.
export const CARRIES_A_STOP: ReadonlySet<Predicate> = new Set([
  "requires",
  "requisite",
  "binds-to",
  "part-of",
]);
const LEAVES_RUNNING: ReadonlySet<Predicate> = new Set(["wants", "after"]);

export interface Step {
  unit: Id;
  via: Predicate;
  through: Id;
}

// Breadth first, each unit once, so a cycle ends and the nearest cause is the
// one reported.
function walk(
  start: Id,
  next: (at: Id) => { to: Id; fact: Fact }[],
): { rows: Step[]; because: Fact[]; reached: Set<Id> } {
  const rows: Step[] = [];
  const because: Fact[] = [];
  const reached = new Set<Id>([start]);
  const queue: Id[] = [start];
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    for (const { to, fact } of next(at)) {
      if (reached.has(to)) continue;
      reached.add(to);
      rows.push({ unit: to, via: fact.predicate, through: at });
      because.push(fact);
      queue.push(to);
    }
  }
  return { rows, because, reached };
}

const byTarget = (a: { to: Id }, b: { to: Id }): number =>
  a.to < b.to ? -1 : a.to > b.to ? 1 : 0;
const INCOMPLETE = "this answer may be missing dependencies";

// What goes down with this unit: everything that requires it, is bound to it
// or is part of it, and everything that does so to those.
export function stops(v: View, unit: Id): Answer<Step> {
  const dependents = (at: Id) =>
    (v.pointingAt.get(at) ?? []).filter((fact) => CARRIES_A_STOP.has(fact.predicate))
                                .map((fact) => ({ to: fact.subject, fact }))
                                .sort(byTarget);
  const { rows, because, reached } = walk(unit, dependents);

  const spared = new Set<Id>();
  for (const stopped of reached) {
    for (const fact of v.pointingAt.get(stopped) ?? []) {
      if (LEAVES_RUNNING.has(fact.predicate) && !reached.has(fact.subject))
        spared.add(fact.subject);
    }
  }
  const undefinedUnits = rows.map((row) => row.unit)
                             .filter((id) => !defined(v, id));
  const notes = [
    ...(spared.size === 0
      ? []
      : [
          `${spared.size} units want or order after these and keep running: ${[...spared].sort().map(short).join(", ")}`,
        ]),
    ...(undefinedUnits.length === 0
      ? []
      : [
          `named as depending on these but not defined in this flake: ${undefinedUnits.map(short).join(", ")}`,
        ]),
    ...gap(v, unit, "units", INCOMPLETE),
  ];
  return { rows, because, notes };
}

// What this unit goes down with: the same relations, walked forward.
export function needs(v: View, unit: Id): Answer<Step> {
  const requirements = (at: Id) =>
    (v.about.get(at) ?? []).filter((fact) => CARRIES_A_STOP.has(fact.predicate))
                           .map((fact) => ({ to: fact.object as Id, fact }))
                           .sort(byTarget);
  const { rows, because } = walk(unit, requirements);
  const missing = rows.map((row) => row.unit).filter((id) => !defined(v, id));
  const notes = [
    ...(missing.length === 0
      ? []
      : [
          `required but not defined in this flake: ${missing.map(short).join(", ")}`,
        ]),
    ...gap(v, unit, "units", INCOMPLETE),
  ];
  return { rows, because, notes };
}
