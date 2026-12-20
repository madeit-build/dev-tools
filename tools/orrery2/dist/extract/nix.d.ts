export type NixErrorKind = "missing-attr" | "not-serializable" | "bad-flake-ref" | "nix-not-found" | "timeout" | "eval-error";
export declare class NixError extends Error {
    readonly kind: NixErrorKind;
    readonly attrPath: string;
    readonly stderr: string;
    constructor(kind: NixErrorKind, message: string, attrPath: string, stderr: string);
}
export declare function classifyNixError(stderr: string): NixErrorKind;
export declare function buildEvalArgs(flakeRef: string, attrPath: string, apply: string | undefined): string[];
export interface EvalOptions {
    timeoutMs?: number;
    cwd?: string;
}
export declare function nixEval<T>(flakeRef: string, attrPath: string, apply?: string, opts?: EvalOptions): Promise<T>;
export declare function nixEvalOptional<T>(flakeRef: string, attrPath: string, apply?: string, opts?: EvalOptions): Promise<T | null>;
export interface FlakeMetadata {
    description?: string;
    revision?: string;
    path?: string;
    dirtyRevision?: string;
    locked?: {
        narHash?: string;
    };
    locks: {
        nodes: Record<string, {
            inputs?: Record<string, string | string[]>;
        }>;
    };
}
export declare function flakeMetadata(flakeRef: string, opts?: EvalOptions): Promise<FlakeMetadata>;
//# sourceMappingURL=nix.d.ts.map