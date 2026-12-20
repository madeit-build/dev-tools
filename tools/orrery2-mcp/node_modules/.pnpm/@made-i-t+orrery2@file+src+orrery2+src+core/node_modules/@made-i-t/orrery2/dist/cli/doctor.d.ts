import { type HostRef } from "../extract/discover";
import type { Snapshot } from "../extract/extract";
import { type FlakeMetadata } from "../extract/nix";
export interface DoctorDeps {
    nixVersion(): Promise<string>;
    metadata(flakeRef: string): Promise<FlakeMetadata>;
    hosts(flakeRef: string): Promise<HostRef[]>;
    probe(flakeRef: string, host: HostRef): Promise<string>;
    newest(flakeRef: string): Promise<Snapshot | null>;
    now(): Date;
}
export declare const SYSTEM: DoctorDeps;
export declare function doctor(flakeRef: string, deps?: DoctorDeps, print?: (line: string) => void): Promise<number>;
//# sourceMappingURL=doctor.d.ts.map