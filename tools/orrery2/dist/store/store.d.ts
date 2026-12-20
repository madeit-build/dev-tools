import type { Snapshot } from "../extract/extract";
export declare function stateDir(env: Record<string, string | undefined>, flakeRef: string): string;
export declare function saveSnapshot(dir: string, snapshot: Snapshot): Promise<string>;
export declare class AmbiguousRevision extends Error {
    readonly asked: string;
    readonly candidates: string[];
    constructor(asked: string, candidates: string[]);
}
export declare function loadSnapshot(dir: string, rev?: string, warn?: (line: string) => void): Promise<Snapshot | null>;
//# sourceMappingURL=store.d.ts.map