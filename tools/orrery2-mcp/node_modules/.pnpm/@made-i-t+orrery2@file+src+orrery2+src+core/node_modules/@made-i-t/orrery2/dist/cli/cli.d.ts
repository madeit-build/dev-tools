import { type Snapshot } from "../extract/extract";
declare const QUERIES: readonly ["stops", "needs", "where", "show"];
type Query = (typeof QUERIES)[number];
declare const HOST_QUERIES: readonly ["why-red", "dark"];
type HostQuery = (typeof HOST_QUERIES)[number];
type Command = Query | HostQuery | "snapshot" | "export" | "note" | "diff" | "hosts" | "flake";
export interface Args {
    command: Command;
    subject: string;
    flake: string | undefined;
    rev: string | undefined;
    host: string | undefined;
    against: string | undefined;
    out: string | undefined;
    health: string[];
    healthUrl: string | undefined;
    notes: string | undefined;
    text: string;
    json: boolean;
    because: boolean;
    fresh: boolean;
}
export declare function parseArgs(argv: string[]): Args | string;
export interface World {
    argv: string[];
    out(text: string): void;
    err(text: string): void;
    now(): Date;
    extract(flake: string): Promise<Snapshot>;
    load(flake: string, rev?: string): Promise<Snapshot | null>;
    save(flake: string, snapshot: Snapshot): Promise<string>;
    write(path: string, text: string): Promise<void>;
    env: Record<string, string | undefined>;
    read(path: string): Promise<{
        text: string;
        modified: Date;
    } | null>;
    append(path: string, text: string): Promise<void>;
    get(url: string): Promise<string>;
    user(): string;
}
export declare function run(world: World): Promise<number>;
export declare function connectionFault(error: unknown): string;
export declare const SYSTEM: Omit<World, "argv">;
export {};
//# sourceMappingURL=cli.d.ts.map