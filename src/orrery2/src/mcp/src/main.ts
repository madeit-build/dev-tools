#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SYSTEM } from "@made-i-t/orrery2/dist/cli/cli";
import { configuredFlake } from "@made-i-t/orrery2/dist/cli/flake";
import { createServer } from "./server";

// stdout is the protocol's wire, so every log line goes to stderr.
const log = (event: string, fields: Record<string, unknown>): void => {
  process.stderr.write(`${JSON.stringify({ event, ...fields })}\n`);
};

async function main(): Promise<void> {
  const argument = process.argv[2];
  if (argument?.startsWith("-")) {
    process.stderr.write(
      "usage: orrery2-mcp [flake]   (or set ORRERY_FLAKE)\n\n  Answers questions about the snapshots of one flake, over MCP on stdio.\n  Take a snapshot first: orrery2 snapshot <flake>\n  ORRERY_HEALTH_URL (a Prometheus) or ORRERY_HEALTH, and ORRERY_NOTES, lay doctor runs and notes over it.\n  With no flake it still starts, and each tool says which setting to fill.\n",
    );
    process.exitCode = 2;
    return;
  }
  const flake = configuredFlake(argument, process.env);
  if (flake === null) {
    log("server.started", {
      flake: false,
      hint: "no flake set; give one as the argument or in ORRERY_FLAKE",
    });
  } else {
    const newest = await SYSTEM.load(flake);
    log("server.started", {
      flake: true,
      snapshot: newest ? newest.rev : null,
      hint: newest
        ? undefined
        : "no snapshot yet; run: orrery2 snapshot <flake>",
    });
  }
  await createServer({ flake, world: SYSTEM, log }).connect(
    new StdioServerTransport(),
  );
}

main().catch((error: unknown) => {
  log("server.failed", {
    error: error instanceof Error ? error.message : String(error),
    hint: "check the flake path given and that HOME or XDG_STATE_HOME is set",
  });
  process.exitCode = 1;
});
