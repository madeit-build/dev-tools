import { hostId, parseId, type Fact, type Id } from "../facts";
import { defined, type Answer, type View } from "./view";
import { needs } from "./walk";

export type Status = "ok" | "warn" | "fail";
const WORSE: Record<Status, number> = { ok: 0, warn: 1, fail: 2 };

export interface HealthRow {
  check: Id;
  status: Status;
  // The link from check to unit was matched by name, not declared.
  inferred: boolean;
  at: string;
}

const healthFact = (v: View, check: Id): Fact | undefined =>
  (v.about.get(check) ?? []).find((fact) => fact.predicate === "health");
const seenAt = (fact: Fact): string => (fact.source.kind === "observed" ? fact.source.at : "");
const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// A unit's health is the worst of the checks about it. No check is not the
// same as fine, so that case is null and a caller has to say "unknown".
export function healthOf(v: View, unit: Id): { status: Status | null; checks: HealthRow[] } {
  const checks: HealthRow[] = [];
  for (const link of v.pointingAt.get(unit) ?? []) {
    if (link.predicate !== "checks") continue;
    const seen = healthFact(v, link.subject);
    if (seen === undefined) continue;
    checks.push({ check: link.subject, status: seen.object as Status, inferred: link.source.kind === "inferred", at: seenAt(seen) });
  }
  checks.sort((a, b) => byId(a.check, b.check));
  const worst = checks.reduce<Status | null>((held, row) => (held === null || WORSE[row.status] > WORSE[held] ? row.status : held), null);
  return { status: worst, checks };
}

export interface RedCheck {
  check: Id;
  status: Status;
  about: Id[];
}
export interface RedGroup {
  // What every check in the group needs, or null for checks about no unit.
  shared: Id | null;
  // What the shared unit's own checks say, when it has any.
  sharedStatus: Status | null;
  checks: RedCheck[];
}

const onHost = (v: View, host: string, kind: string): Id[] =>
  (v.pointingAt.get(hostId(host)) ?? [])
    .filter((fact) => fact.predicate === "on" && parseId(fact.subject).kind === kind)
    .map((fact) => fact.subject);

// A host's failing and warning checks, grouped under the nearest unit they
// all need. Ten red rows that share a database are one thing to look at.
export function whyRed(v: View, host: string): Answer<RedGroup> {
  if (!defined(v, hostId(host))) return { rows: [], because: [], notes: [`no host named ${host} in this snapshot`] };
  const checks = [...new Set(onHost(v, host, "check"))].filter((check) => healthFact(v, check) !== undefined);
  if (checks.length === 0) {
    return { rows: [], because: [], notes: [`no doctor run for ${host} is loaded; pass --health ${host}=<sink file>`] };
  }
  const incomplete = (v.about.get(hostId(host)) ?? [])
    .filter((fact) => fact.predicate === "skipped")
    .map((fact) => `incomplete: ${String(fact.object)}`);

  const because: Fact[] = [];
  const reach = new Map<Id, Set<Id>>();
  const reachOf = (unit: Id): Set<Id> => {
    const held = reach.get(unit);
    if (held) return held;
    const walked = needs(v, unit);
    const set = new Set<Id>([unit, ...walked.rows.map((row) => row.unit)]);
    reach.set(unit, set);
    return set;
  };

  const red: (RedCheck & { reaches: Set<Id> })[] = [];
  for (const check of checks.sort(byId)) {
    const seen = healthFact(v, check) as Fact;
    if (seen.object === "ok") continue;
    const links = (v.about.get(check) ?? []).filter((fact) => fact.predicate === "checks");
    const about = links.map((fact) => fact.object as Id).sort(byId);
    because.push(seen, ...links);
    red.push({ check, status: seen.object as Status, about, reaches: new Set(about.flatMap((unit) => [...reachOf(unit)])) });
  }
  if (red.length === 0) return { rows: [], because: [], notes: [`nothing is failing or warning on ${host} in this run`, ...incomplete] };

  const rows: RedGroup[] = [];
  let left = red.filter((row) => row.about.length > 0);
  while (left.length > 0) {
    const counts = new Map<Id, number>();
    for (const row of left) for (const unit of row.reaches) counts.set(unit, (counts.get(unit) ?? 0) + 1);
    // Most checks first. On a tie, the unit that itself needs the most is
    // the nearest one they share: the schema, not the target under it.
    const [shared] = [...counts.keys()].sort(
      (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || reachOf(b).size - reachOf(a).size || byId(a, b),
    );
    const grouped = left.filter((row) => row.reaches.has(shared));
    for (const row of grouped) {
      for (const unit of row.about) if (unit !== shared) because.push(...needs(v, unit).because);
    }
    rows.push({ shared, sharedStatus: healthOf(v, shared).status, checks: grouped.map(({ check, status, about }) => ({ check, status, about })) });
    left = left.filter((row) => !row.reaches.has(shared));
  }
  const aboutNothing = red.filter((row) => row.about.length === 0);
  if (aboutNothing.length > 0) {
    rows.push({ shared: null, sharedStatus: null, checks: aboutNothing.map(({ check, status, about }) => ({ check, status, about })) });
  }
  return {
    rows,
    because: [...new Set(because)],
    notes: ["a shared dependency is where to look first, not a diagnosis; which unit a check is about is matched by name", ...incomplete],
  };
}

// Units nothing watches: no check is about them and no person has written
// about them.
export function dark(v: View, host: string): Answer<{ unit: Id }> {
  if (!defined(v, hostId(host))) return { rows: [], because: [], notes: [`no host named ${host} in this snapshot`] };
  const rows = [...new Set(onHost(v, host, "unit"))]
    .filter((unit) => defined(v, unit))
    .filter((unit) => !(v.pointingAt.get(unit) ?? []).some((fact) => fact.predicate === "checks"))
    .filter((unit) => !(v.about.get(unit) ?? []).some((fact) => fact.predicate === "note"))
    .sort(byId)
    .map((unit) => ({ unit }));
  return { rows, because: [], notes: [] };
}
