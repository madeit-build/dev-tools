import { type Fact } from "../facts";
import { type HostRef } from "./discover";
import { type FlakeMetadata } from "./nix";
export interface Snapshot {
    rev: string;
    dirty: boolean;
    flake: string;
    at: string;
    facts: Fact[];
}
export interface Deps {
    hosts(flakeRef: string): Promise<HostRef[]>;
    metadata(flakeRef: string): Promise<FlakeMetadata>;
    evaluate(flakeRef: string, attrPath: string, apply: string): Promise<unknown>;
    now(): Date;
    log(event: string, fields: Record<string, unknown>): void;
}
export declare const SYSTEM: Deps;
export declare function extract(flakeRef: string, deps?: Deps): Promise<Snapshot>;
//# sourceMappingURL=extract.d.ts.map