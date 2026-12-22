import type { Look, Stream } from "./follow.js";
export declare const HELLO = "connected";
export declare function lookCommand(unit: string): string;
export declare function journalCommand(unit: string, from: Stream): string;
export declare function parseLook(output: string): Look | undefined;
//# sourceMappingURL=remote.d.ts.map