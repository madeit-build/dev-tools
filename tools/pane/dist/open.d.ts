export type Side = "right" | "above";
export type PaneState = "running" | "ended" | "gone";
export interface Rex {
    whereAmI(): Promise<{
        block: string;
        window: string;
    }>;
    blocks(window: string): Promise<string[]>;
    state(block: string): Promise<PaneState>;
    open(side: Side, target: string, beside: string): Promise<string>;
    close(block: string): Promise<void>;
}
export interface Memory {
    read(): Record<string, string>;
    write(panes: Record<string, string>): void;
}
export type Opened = {
    did: "opened";
    side: Side;
    block: string;
} | {
    did: "kept";
    block: string;
    here: boolean;
};
export declare function placement(blocks: readonly string[], mine: string, ours: readonly string[]): Side;
export declare function openDeploy(target: string, rex: Rex, memory: Memory): Promise<Opened>;
//# sourceMappingURL=open.d.ts.map