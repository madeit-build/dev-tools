import type { Rule } from "./rule";
export interface RawJob {
    enable: boolean;
    program: string | null;
    keepAlive: boolean;
    runAtLoad: boolean | null;
    interval: number | null;
    calendar: boolean;
    watchPaths: number;
    user: string | null;
    fingerprint: string | null;
}
export interface RawDarwin {
    daemons: Record<string, RawJob>;
    agents: Record<string, RawJob>;
    user: Record<string, RawJob>;
    home: Record<string, Record<string, RawJob>> | null;
}
export declare const launchdRule: Rule<RawDarwin>;
//# sourceMappingURL=launchd.d.ts.map