import type { Rule } from "./rule";
interface RawUnit {
    description: string;
    wantedBy?: string[];
    requiredBy?: string[];
    after?: string[];
    requires?: string[];
    requisite?: string[];
    wants?: string[];
    bindsTo?: string[];
    partOf?: string[];
}
interface RawService extends RawUnit {
    restartIfChanged: boolean;
    stopIfChanged: boolean;
    reloadIfChanged: boolean;
    exec: unknown;
    user: string | null;
    type: string | null;
}
export interface RawSystemd {
    services: Record<string, RawService>;
    timers: Record<string, RawUnit & {
        calendar: string | string[] | null;
        unit: string | null;
    }>;
    targets: Record<string, RawUnit>;
    sockets: Record<string, RawUnit>;
    fingerprints: Record<string, string | null>;
}
export declare function normalizeExec(exec: unknown): string | null;
export declare const unitsRule: Rule<RawSystemd>;
export {};
//# sourceMappingURL=units.d.ts.map