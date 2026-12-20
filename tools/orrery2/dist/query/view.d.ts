import { type Fact, type Id } from "../facts";
export interface View {
    facts: Fact[];
    about: Map<Id, Fact[]>;
    pointingAt: Map<Id, Fact[]>;
}
export interface Answer<Row> {
    rows: Row[];
    because: Fact[];
    notes: string[];
}
export declare function view(facts: Fact[]): View;
export declare const defined: (v: View, id: Id) => boolean;
export declare const short: (id: Id) => string;
export declare function resolve(v: View, typed: string): Id[];
export declare function gap(v: View, thing: Id, rule: string, consequence: string): string[];
//# sourceMappingURL=view.d.ts.map