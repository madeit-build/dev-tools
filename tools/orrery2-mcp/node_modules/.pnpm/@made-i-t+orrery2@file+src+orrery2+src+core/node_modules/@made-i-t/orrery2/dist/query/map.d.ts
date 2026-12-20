import { type Id, type Predicate } from "../facts";
import type { Change, Comparison } from "./compare";
import { type Status } from "./health";
import type { View } from "./view";
export type Lens = "runtime" | "declaration" | "health" | "deploy";
export type Place = {
    kind: "fleet";
} | {
    kind: "host";
    host: string;
};
export interface Shown {
    jobs: boolean;
    targets: boolean;
    ordering: boolean;
    quiet: boolean;
}
export interface MapNode {
    id: Id;
    label: string;
    kind: string;
    defined: boolean;
    detail: string | null;
    count?: number;
    change?: Pick<Change, "effect" | "changed" | "through" | "comesBack"> | null;
    health?: {
        status: Status;
        inferred: boolean;
        at: string;
        checks: number;
    } | null;
}
export type Strength = "hard" | "soft" | "order" | "declared";
export interface MapEdge {
    from: Id;
    to: Id;
    predicate: Predicate;
    strength: Strength;
}
export interface Hidden {
    reason: string;
    count: number;
    toggle: keyof Shown | null;
    counts: "defined" | "undefined";
}
export interface FleetMap {
    nodes: MapNode[];
    edges: MapEdge[];
    hidden: Hidden[];
    notes: string[];
}
export declare function mapOf(v: View, place: Place, lens: Lens, shown: Shown, pinned?: Id, comparison?: Pick<Comparison, "rows" | "notes" | "compared">): FleetMap;
//# sourceMappingURL=map.d.ts.map