export interface Look {
    readonly run: string | undefined;
    readonly since: number | undefined;
    /** The host's own clock, so a Mac whose clock is off does not ask for the wrong lines. */
    readonly now: number;
}
export type Stream = {
    readonly since: number;
} | {
    readonly after: string;
};
export type Outcome = "worked" | "lost";
export interface Watched {
    readonly target: string;
    readonly unit: string;
    readonly from: string;
}
export interface World {
    look(): Promise<Look | undefined>;
    stream(where: Stream): AsyncIterable<string>;
    say(line: string): void;
    sleep(ms: number): Promise<void>;
    now(): number;
}
export declare function followDeploys(watched: Watched, world: World, limits: {
    patienceMs: number;
}): Promise<Outcome>;
//# sourceMappingURL=follow.d.ts.map