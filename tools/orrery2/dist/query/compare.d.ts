import { type Id, type Predicate } from "../facts";
import { type Answer, type View } from "./view";
export declare const EFFECTS: readonly ["is new", "stops and is removed", "reloads", "stops, then starts", "restarts", "keeps running on the old definition", "is started again, never stopped", "stops with it", "restarts with it"];
export type Effect = (typeof EFFECTS)[number];
export interface Change {
    unit: Id;
    changed: boolean;
    effect: Effect;
    via: Predicate | null;
    through: Id | null;
    comesBack: boolean | null;
}
export interface Comparison extends Answer<Change> {
    compared: string[];
}
export declare function compare(before: View, after: View, host?: string): Comparison;
//# sourceMappingURL=compare.d.ts.map