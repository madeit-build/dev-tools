export type Command = {
    do: "open";
    target: string;
} | {
    do: "watch";
    target: string;
    thenClose: boolean;
} | {
    do: "doctor";
} | {
    do: "help";
} | {
    do: "usage";
    why: string;
};
export declare const USAGE = "pane: a Rex pane that follows a long job, beside the pane you are in\n\n  pane deploy <host>         open a pane that follows <host>'s deploy\n  pane watch deploy <host>   follow it right here, without a pane\n  pane doctor                check what pane needs, likeliest problem first";
export declare function readCommand(args: readonly string[]): Command;
//# sourceMappingURL=command.d.ts.map