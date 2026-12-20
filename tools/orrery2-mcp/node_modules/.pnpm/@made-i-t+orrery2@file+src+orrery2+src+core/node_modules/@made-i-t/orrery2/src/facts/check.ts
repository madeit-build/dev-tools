import type { Fact } from "./fact";
import { isId } from "./ids";
import { PREDICATES } from "./predicates";

// What is wrong with a fact, or null. Every rule's output is held to this.
export function checkFact(fact: Fact): string | null {
  if (!isId(fact.subject))
    return `subject is not an id: ${String(fact.subject)}`;
  const known = (PREDICATES as Record<string, { object: "id" | "value" }>)[
    fact.predicate
  ];
  if (!known)
    return `unregistered predicate ${fact.predicate}; add it to predicates.ts with its reason`;
  if (known.object === "id" && !isId(fact.object)) {
    return `${fact.predicate} on ${fact.subject} owes an id and got ${JSON.stringify(fact.object)}`;
  }
  if (
    known.object === "value"
    && typeof fact.object === "object"
    && fact.object !== null
  ) {
    return `${fact.predicate} on ${fact.subject} owes a plain value`;
  }
  return null;
}
