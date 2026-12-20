export interface Check {
    name: string;
    ok: boolean;
    detail: string;
    fix: string;
}
/**
 * Checks run in the order things are most likely to be wrong: prettier itself,
 * then the prettier version's feature surface, then this project's config, then
 * the runtime's own capability, then the two settings needed for a hang to fire.
 *
 * Three of the six checks below never read the parsed config at all
 * ("prettier resolves", "operator position supported", and "typescript
 * scanner available"). When the config fails to parse, those three still
 * run - only the three that genuinely need it are skipped - so a broken
 * .prettierrc.json doesn't hide an unrelated failure (like a missing
 * TypeScript scanner) behind an early return.
 */
export declare function collectChecks(root: string): Promise<Check[]>;
export declare function renderChecks(checks: readonly Check[]): string;
export declare function runDoctor(root: string): Promise<number>;
//# sourceMappingURL=doctor.d.ts.map