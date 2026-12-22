export interface Check {
    readonly name: string;
    readonly tryNext: string;
    check(): Promise<string>;
}
export declare function runDoctor(checks: readonly Check[], say: (line: string) => void): Promise<boolean>;
//# sourceMappingURL=doctor.d.ts.map