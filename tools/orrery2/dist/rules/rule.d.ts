import type { Fact } from "../facts";
export interface Projection {
    root: "config" | "options";
    attr: string;
    apply: string;
}
export interface Rule<Raw> {
    name: string;
    platform: "nixos" | "darwin";
    reads: Projection;
    derive(host: string, raw: Raw, rev: string, flakePath?: string | null): Fact[];
}
//# sourceMappingURL=rule.d.ts.map