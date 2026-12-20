import type { Fact, Id, Predicate, Source, Value } from "../facts";
import { gap, short, type Answer, type View } from "./view";

export interface Declaration {
  module: Id;
  alsoDeclares: Id[];
}

// Which module declares a thing, and what else that module declares.
export function where(v: View, thing: Id): Answer<Declaration> {
  const because = (v.about.get(thing) ?? []).filter(
    (fact) => fact.predicate === "declared-in",
  );
  const rows = because
    .map((fact) => fact.object as Id)
    .sort()
    .map((module) => ({
      module,
      alsoDeclares: (v.pointingAt.get(module) ?? [])
        .filter(
          (fact) => fact.predicate === "declared-in" && fact.subject !== thing,
        )
        .map((fact) => fact.subject)
        .sort(),
    }));
  // A rule that never ran is a different answer from a unit no module
  // declares, and only the second one is about the unit.
  const unknown = gap(
    v,
    thing,
    "provenance",
    `where ${short(thing)} is declared is unknown`,
  );
  const notes =
    rows.length > 0
      ? []
      : unknown.length > 0
        ? unknown
        : [
            `no module is recorded as declaring ${short(thing)}; it may come from a unit file a package ships`,
          ];
  return { rows, because, notes };
}

export interface ShownFact {
  direction: "out" | "in";
  predicate: Predicate;
  object: Id | Value;
  source: Source["kind"];
}

const order = (a: ShownFact, b: ShownFact): number =>
  a.predicate < b.predicate
    ? -1
    : a.predicate > b.predicate
      ? 1
      : String(a.object) < String(b.object)
        ? -1
        : 1;

// Every fact about a thing: what it says of itself, then what others say of it.
export function show(v: View, thing: Id): Answer<ShownFact> {
  const out = v.about.get(thing) ?? [];
  const incoming = v.pointingAt.get(thing) ?? [];
  const row =
    (direction: ShownFact["direction"]) =>
    (fact: Fact): ShownFact => ({
      direction,
      predicate: fact.predicate,
      object: direction === "out" ? fact.object : fact.subject,
      source: fact.source.kind,
    });
  return {
    rows: [
      ...out.map(row("out")).sort(order),
      ...incoming.map(row("in")).sort(order),
    ],
    because: [...out, ...incoming],
    notes:
      out.length + incoming.length === 0
        ? [`nothing is known about ${short(thing)}`]
        : [],
  };
}
