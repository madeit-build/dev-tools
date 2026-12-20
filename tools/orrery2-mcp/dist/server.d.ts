import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type World } from "@made-i-t/orrery2/dist/cli/cli";
import { z } from "zod";
export interface Options {
    flake: string | null;
    world: Omit<World, "argv">;
    log(event: string, fields: Record<string, unknown>): void;
}
type Input = Record<string, unknown>;
interface Tool {
    name: string;
    title: string;
    description: string;
    input: Record<string, z.ZodType>;
    argv(input: Input): string[];
}
export declare const TOOLS: Tool[];
export declare function configuredFlake(argument: string | undefined, env: Record<string, string | undefined>): string | null;
export declare function readOnly(world: Omit<World, "argv">): Omit<World, "argv">;
export declare function createServer(options: Options): McpServer;
export {};
//# sourceMappingURL=server.d.ts.map