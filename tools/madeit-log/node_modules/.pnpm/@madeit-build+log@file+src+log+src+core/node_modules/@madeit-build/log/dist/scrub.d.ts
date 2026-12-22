export declare const REDACTED = "[redacted]";
export interface ScrubRule {
    /** What `scrubbed` counts under. Safe to log. */
    readonly name: string;
    /** Needs the g flag. */
    readonly pattern: RegExp;
    /**
     * What stands in for a match, given the match and its groups. Returning the
     * match unchanged keeps it. Without this the whole match becomes REDACTED.
     */
    readonly replace?: (match: string, ...groups: (string | undefined)[]) => string;
}
export interface Scrubbed {
    readonly text: string;
    /** Rule name to how many matches that rule changed. Names and counts only. */
    readonly hits: Readonly<Record<string, number>>;
}
/**
 * Applied in this order. The PEM block is first: its body is base64 that the
 * blob rule would otherwise eat piecemeal, leaving the BEGIN and END lines.
 * Every quantifier that could run long is bounded or anchored, because callers
 * feed this text they do not control.
 */
export declare const DEFAULT_RULES: readonly ScrubRule[];
export declare function scrubbed(text: string, rules?: readonly ScrubRule[]): Scrubbed;
export declare function scrub(text: string, rules?: readonly ScrubRule[]): string;
//# sourceMappingURL=scrub.d.ts.map