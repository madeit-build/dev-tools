import type { Predicate } from "./predicates";
export type Id = string;
export type Value = string | number | boolean | null;
export type Source = {
    kind: "declared";
    rev: string;
} | {
    kind: "inferred";
    rev: string;
    rule: string;
    evidence: string;
} | {
    kind: "observed";
    by: string;
    at: string;
} | {
    kind: "noted";
    by: string;
    at: string;
};
export interface Fact {
    subject: Id;
    predicate: Predicate;
    object: Id | Value;
    source: Source;
}
export declare function factKey(fact: Fact): string;
export declare function compareFacts(a: Fact, b: Fact): number;
//# sourceMappingURL=fact.d.ts.map