import { isId, isRelation, parseId, type Fact, type Id } from "../facts";

// Facts indexed for walking: by who they are about, and by who they point at.
export interface View {
  facts: Fact[];
  about: Map<Id, Fact[]>;
  pointingAt: Map<Id, Fact[]>;
}

// Every answer carries the facts it stands on. A caller that cannot check an
// answer has no reason to trust it.
export interface Answer<Row> {
  rows: Row[];
  because: Fact[];
  notes: string[];
}

export function view(facts: Fact[]): View {
  const about = new Map<Id, Fact[]>();
  const pointingAt = new Map<Id, Fact[]>();
  const add = (index: Map<Id, Fact[]>, key: Id, fact: Fact): void => {
    const held = index.get(key);
    if (held) held.push(fact);
    else index.set(key, [fact]);
  };
  for (const fact of facts) {
    add(about, fact.subject, fact);
    if (isRelation(fact.predicate) && isId(fact.object))
      add(pointingAt, fact.object, fact);
  }
  return { facts, about, pointingAt };
}

export const defined = (v: View, id: Id): boolean =>
  (v.about.get(id) ?? []).some((fact) => fact.predicate === "is");

// A unit's name without its host, for a note a person reads.
export const short = (id: Id): string => parseId(id).name;

// What a person typed, as ids: a full id, "host/name", or a bare name. A
// service may be named without its suffix. Several ids come back when the
// name is on several hosts, and the caller decides what to do about that.
export function resolve(v: View, typed: string): Id[] {
  const known = new Set<Id>([...v.about.keys(), ...v.pointingAt.keys()]);
  if (known.has(typed)) return [typed];
  const slash = typed.indexOf("/");
  const host = slash > 0 ? typed.slice(0, slash) : null;
  const name = slash > 0 ? typed.slice(slash + 1) : typed;
  const matches = [...known].filter((id) => {
    const parsed = parseId(id);
    if (host !== null && parsed.host !== host) return false;
    if (host === null && parsed.host === null) return parsed.name === name;
    return parsed.name === name || parsed.name === `${name}.service`;
  });
  return matches.sort();
}
