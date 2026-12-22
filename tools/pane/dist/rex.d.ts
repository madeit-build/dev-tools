import type { PaneState, Rex, Side } from "./open.js";
import { type Finished } from "./processes.js";
export interface Self {
    readonly node: string;
    readonly script: string;
    readonly path: string;
}
/** `rex wait` exits with the pane's own status, so the status alone cannot say "still running" or "no such pane". */
export declare function paneState({ stdout, stderr }: Finished): PaneState;
export declare function watchArguments(side: Side, target: string, beside: string, self: Self): string[];
export declare function closeLaterArguments(block: string, seconds: number): string[];
export declare function rexCommand(self: Self): Rex;
//# sourceMappingURL=rex.d.ts.map