import type { Id, Predicate } from "../facts";
import { type Answer, type View } from "./view";
export declare const CARRIES_A_STOP: ReadonlySet<Predicate>;
export interface Step {
    unit: Id;
    via: Predicate;
    through: Id;
}
export declare function stops(v: View, unit: Id): Answer<Step>;
export declare function needs(v: View, unit: Id): Answer<Step>;
//# sourceMappingURL=walk.d.ts.map