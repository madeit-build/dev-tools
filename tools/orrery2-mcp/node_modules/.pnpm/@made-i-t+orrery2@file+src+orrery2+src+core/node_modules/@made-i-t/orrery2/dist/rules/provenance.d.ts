import type { Rule } from "./rule";
interface Definition {
    file: string;
    names: string[];
}
export interface RawProvenance {
    services: Definition[];
    timers: Definition[];
}
export declare const provenanceRule: Rule<RawProvenance>;
export {};
//# sourceMappingURL=provenance.d.ts.map