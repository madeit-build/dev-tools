#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SYSTEM } from "@made-i-t/orrery2/dist/cli/cli";
import { createServer } from "./server";

// stdout is the protocol's wire, so every log line goes to stderr.
const log = (event: string, fields: Record<string, unknown>): void => {
  process.stderr.write(`${JSON.stringify({ event, ...fields })}\n`);
};

async function main(): Promise<void> {
  const flake = process.argv[2] ?? process.env.ORRERY_FLAKE;
  if (!flake || flake.startsWith("-")) {
    process.stderr.write(
      "usage: node dist/main.js <flake>   (or set ORRERY_FLAKE)\n\n  Answers questions about the snapshots of one flake, over MCP on stdio.\n  Take a snapshot first: orrery2 snapshot <flake>\n  ORRERY_HEALTH and ORRERY_NOTES lay a doctor run and notes over it.\n",
    );
    process.exitCode = 2;
    return;
  }
  const newest = await SYSTEM.load(flake);
  log("server.started", {
    snapshot: newest ? newest.rev : null,
    hint: newest ? undefined : "no snapshot yet; run: orrery2 snapshot <flake>",
  });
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
