import type { Fact } from "./fact";
export declare const REDACTED = "<redacted>";
export declare function scrubText(text: string): string;
export declare function toRepoPath(path: string): string;
export declare const isSecretName: (name: string) => boolean;
export declare const printable: (text: string) => string;
export declare function cleanText(given: string): string;
export declare function cleanId(given: string): string;
export declare function sanitizeFact(fact: Fact): Fact;
export declare function isoTime(text: string): string;
export declare function cleanFlakeRef(flakeRef: string): string;
//# sourceMappingURL=sanitize.d.ts.map