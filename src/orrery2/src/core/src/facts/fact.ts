import type { Predicate } from "./predicates";

// "<kind>:<host>/<name>", or "<kind>:<name>" for a kind no host owns.
export type Id = string;
export type Value = string | number | boolean | null;

// Where a fact came from. This is the whole honesty of the tool: a view draws
// a declared fact solid and anything else differently, and an answer can say
// which of these it stands on.
export type Source =
  // Nix said so, at this revision of the flake.
  | { kind: "declared"; rev: string }
  // Read out of free-form text by a rule, and so possibly wrong.
  | { kind: "inferred"; rev: string; rule: string; evidence: string }
  // Something outside the flake reported it, at a moment that is now past.
  | { kind: "observed"; by: string; at: string }
  // A person wrote it.
  | { kind: "noted"; by: string; at: string };

export interface Fact {
  subject: Id;
  predicate: Predicate;
  object: Id | Value;
  source: Source;
}

// What a fact states, apart from who said it and when. Two snapshots hold the
// same statement when their keys match, which is what a comparison subtracts.
export function factKey(fact: Fact): string {
  return JSON.stringify([fact.subject, fact.predicate, fact.object]);
}

export function compareFacts(a: Fact, b: Fact): number {
  const left = factKey(a),
    right = factKey(b);
  return left < right ? -1 : left > right ? 1 : 0;
}
