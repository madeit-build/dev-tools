export interface Finished {
    readonly status: number;
    readonly stdout: string;
    readonly stderr: string;
}
/** Never rejects: status -1 is a command that was stopped or never ran, with why in stderr. */
export declare function run(command: string, args: readonly string[], timeoutMs?: number): Promise<Finished>;
/** Outlives this process, which is the point. */
export declare function leaveRunning(command: string, args: readonly string[]): void;
export declare function lines(command: string, args: readonly string[]): AsyncGenerator<string>;
//# sourceMappingURL=processes.d.ts.map