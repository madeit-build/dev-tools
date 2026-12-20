#!/usr/bin/env node
// Starts every MCP server a built plugin registers, the way Claude Code
// would on a machine where no option has been filled, and asks each for its
// tools over stdio.
//
//   node plugin/mcp-smoke.mjs <built plugin directory>
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const plugin = resolve(process.argv[2] ?? "");
const { mcpServers = {} } = JSON.parse(
  readFileSync(join(plugin, ".mcp.json"), "utf8"),
);
const inPlugin = (text) => text.replaceAll("${CLAUDE_PLUGIN_ROOT}", plugin);

function listTools(name, server) {
  return new Promise((done, fail) => {
    const child = spawn(
      inPlugin(server.command),
      (server.args ?? []).map(inPlugin),
      {
        // An unfilled option is left as written: the hardest case for a server.
        env: { ...process.env, ...server.env },
        stdio: ["pipe", "pipe", "ignore"],
      },
    );
    const timer = setTimeout(() => {
      child.kill();
      fail(new Error(`${name} did not answer in 20 seconds`));
    }, 20_000);
    const finish = (settle, value) => {
      clearTimeout(timer);
      child.kill();
      settle(value);
    };
    child.on("error", (error) => finish(fail, error));
    child.on("exit", (code) =>
      finish(fail, new Error(`${name} exited with ${code} before answering`)),
    );
    let buffered = "";
    child.stdout.on("data", (chunk) => {
      buffered += chunk;
      const lines = buffered.split("\n");
      buffered = lines.pop() ?? "";
      for (const line of lines.filter((each) => each.trim() !== "")) {
        const message = JSON.parse(line);
        if (message.id === 1) {
          send({ jsonrpc: "2.0", method: "notifications/initialized" });
          send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
        }
        if (message.id === 2) finish(done, message.result?.tools ?? []);
      }
    });
    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "plugin-smoke", version: "0" },
      },
    });
  });
}

let failed = false;
const names = Object.keys(mcpServers);
if (names.length === 0) {
  console.log("FAIL: .mcp.json registers no server");
  failed = true;
}
for (const name of names) {
  try {
    const tools = await listTools(name, mcpServers[name]);
    if (tools.length === 0) throw new Error(`${name} offers no tools`);
    console.log(
      `ok:   MCP server ${name} starts and offers ${tools.length} tools`,
    );
  } catch (error) {
    console.log(`FAIL: ${error.message}`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
