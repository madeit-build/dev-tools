import { type Fact } from "../facts";
import type { Snapshot } from "../extract/extract";
export type Layer = {
    kind: "health";
    host: string;
    at: string;
    complete: boolean;
    unread: number;
} | {
    kind: "notes";
    count: number;
};
export interface Sources {
    health: string[];
    healthUrl: string | undefined;
    notes: string | undefined;
}
export interface Reader {
    env: Record<string, string | undefined>;
    err(text: string): void;
    read(path: string): Promise<{
        text: string;
        modified: Date;
    } | null>;
    get(url: string): Promise<string>;
}
export declare const notesPath: (reader: Reader, sources: Sources) => string | undefined;
export declare function sinkPaths(reader: Reader, sources: Sources): Map<string, string>;
export declare function loadLayers(reader: Reader, sources: Sources, snapshot: Snapshot, live: {
    host: string;
} | "every" | "none"): Promise<{
    facts: Fact[];
    layers: Layer[];
}>;
export declare function observerLines(reader: Reader, sources: Sources, now: Date): Promise<string[]>;
//# sourceMappingURL=layers.d.ts.map