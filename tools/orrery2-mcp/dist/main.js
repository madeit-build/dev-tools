#!/usr/bin/env node
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const cli_1 = require("@made-i-t/orrery2/dist/cli/cli");
const server_1 = require("./server");
// stdout is the protocol's wire, so every log line goes to stderr.
const log = (event, fields) => {
    process.stderr.write(`${JSON.stringify({ event, ...fields })}\n`);
};
async function main() {
    const flake = process.argv[2] ?? process.env.ORRERY_FLAKE;
    if (!flake || flake.startsWith("-")) {
        process.stderr.write("usage: orrery2-mcp <flake>   (or set ORRERY_FLAKE)\n\n  Answers questions about the snapshots of one flake, over MCP on stdio.\n  Take a snapshot first: orrery2 snapshot <flake>\n  ORRERY_HEALTH and ORRERY_NOTES lay a doctor run and notes over it.\n");
        process.exitCode = 2;
        return;
    }
    const newest = await cli_1.SYSTEM.load(flake);
    log("server.started", {
        snapshot: newest ? newest.rev : null,
        hint: newest ? undefined : "no snapshot yet; run: orrery2 snapshot <flake>",
    });
    await (0, server_1.createServer)({ flake, world: cli_1.SYSTEM, log }).connect(new stdio_js_1.StdioServerTransport());
}
main().catch((error) => {
    log("server.failed", {
        error: error instanceof Error ? error.message : String(error),
        hint: "check the flake path given and that HOME or XDG_STATE_HOME is set",
    });
    process.exitCode = 1;
});
//# sourceMappingURL=main.js.map