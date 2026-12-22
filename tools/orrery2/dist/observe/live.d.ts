import { type Sink } from "./doctor";
export declare const LIVE_WINDOW = "15m";
export declare const LIVE_WINDOW_WORDS = "15 minutes";
export declare function liveQuery(address: string): string;
export type LiveRun = Sink & {
    at: string;
};
export declare function readLive(text: string): {
    runs: Map<string, LiveRun>;
};
//# sourceMappingURL=live.d.ts.map