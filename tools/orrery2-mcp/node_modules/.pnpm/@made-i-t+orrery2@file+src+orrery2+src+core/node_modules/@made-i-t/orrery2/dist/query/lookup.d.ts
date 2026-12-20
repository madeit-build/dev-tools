import type { Id, Predicate, Source, Value } from "../facts";
import { type Answer, type View } from "./view";
export interface Declaration {
    module: Id;
    alsoDeclares: Id[];
}
export declare function where(v: View, thing: Id): Answer<Declaration>;
export interface ShownFact {
    direction: "out" | "in";
    predicate: Predicate;
    object: Id | Value;
    source: Source["kind"];
}
export declare function show(v: View, thing: Id): Answer<ShownFact>;
//# sourceMappingURL=lookup.d.ts.map