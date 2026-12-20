import { parseId, type Fact, type Id } from "../facts";
import type { View } from "../query";

// Shorter than this and a name is a common word: "net", "gpu", "ssh".
const SHORTEST_BASE = 4;
const words = (text: string): string[] =>
  text.toLowerCase().split(/[^a-z0-9@._-]+/).map((word) => word.replace(/^[.]+|[.]+$/g, "")).filter(Boolean);
const baseOf = (name: string): string => name.replace(/\.[a-z]+$/, "");

// Which unit a check is about, read from its words. The doctor does not say,
// so this is a guess, and each fact carries the word it was made on so a
// wrong one can be seen for what it is.
export function inferChecks(v: View, observed: Fact[], rev: string): Fact[] {
  const unitsOn = new Map<string, Id[]>();
  const found: Fact[] = [];
  for (const fact of observed) {
    if (fact.predicate !== "health") continue;
    const check = parseId(fact.subject);
    if (check.host === null) continue;
    const units = unitsOn.get(check.host) ?? unitsOf(v, check.host);
    unitsOn.set(check.host, units);

    const slash = check.name.indexOf("/");
    const section = check.name.slice(0, slash).toLowerCase();
    const said = new Set(words(check.name.slice(slash + 1)));
    const byBase = new Map<string, Id[]>();
    for (const unit of units) {
      const name = parseId(unit).name.toLowerCase();
      if (said.has(name)) {
        found.push(inferred(fact.subject, unit, rev, name));
        continue;
      }
      const base = baseOf(name);
      if (base.length < SHORTEST_BASE || !(said.has(base) || section === base)) continue;
      byBase.set(base, [...(byBase.get(base) ?? []), unit]);
    }
    // A timer and the service it starts share a name. Unless the timer was
    // named in full, the check is about the thing that runs.
    for (const [base, sharing] of byBase) {
      const service = sharing.find((unit) => unit.endsWith(".service"));
      for (const unit of service ? [service] : sharing) found.push(inferred(fact.subject, unit, rev, base));
    }
  }
  const once = new Map(found.map((fact) => [`${fact.subject} ${String(fact.object)}`, fact]));
  return [...once.values()];
}

const unitsOf = (v: View, host: string): Id[] =>
  (v.pointingAt.get(`host:${host}`) ?? [])
    .filter((fact) => fact.predicate === "on" && parseId(fact.subject).kind === "unit")
    .map((fact) => fact.subject);

const inferred = (check: Id, unit: Id, rev: string, evidence: string): Fact => ({
  subject: check, predicate: "checks", object: unit, source: { kind: "inferred", rev, rule: "check-names", evidence },
});
