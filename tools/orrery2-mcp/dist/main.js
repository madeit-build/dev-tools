#!/usr/bin/env node
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const cli_1 = require("@made-i-t/orrery2/dist/cli/cli");
const flake_1 = require("@made-i-t/orrery2/dist/cli/flake");
const server_1 = require("./server");
// stdout is the protocol's wire, so every log line goes to stderr.
const log = (event, fields) => {
    process.stderr.write(`${JSON.stringify({ event, ...fields })}\n`);
};
async function main() {
    const argument = process.argv[2];
    if (argument?.startsWith("-")) {
        process.stderr.write("usage: orrery2-mcp [flake]   (or set ORRERY_FLAKE)\n\n  Answers questions about the snapshots of one flake, over MCP on stdio.\n  Take a snapshot first: orrery2 snapshot <flake>\n  ORRERY_HEALTH_URL (a Prometheus) or ORRERY_HEALTH, and ORRERY_NOTES, lay doctor runs and notes over it.\n  With no flake it still starts, and each tool says which setting to fill.\n");
        process.exitCode = 2;
        return;
    }
    const flake = (0, flake_1.configuredFlake)(argument, process.env);
    if (flake === null) {
        log("server.started", {
            flake: false,
            hint: "no flake set; give one as the argument or in ORRERY_FLAKE",
        });
    }
    else {
        const newest = await cli_1.SYSTEM.load(flake);
        log("server.started", {
            flake: true,
            snapshot: newest ? newest.rev : null,
            hint: newest
                ? undefined
                : "no snapshot yet; run: orrery2 snapshot <flake>",
        });
    }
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