#!/usr/bin/env node
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { fileSink, getLogger } from "@madeit-build/log";
import { readCommand, USAGE } from "./command.js";
import { runDoctor } from "./doctor.js";
import { followDeploys } from "./follow.js";
import { fileMemory } from "./memory.js";
import { openDeploy, placement } from "./open.js";
import { leaveRunning, lines, run } from "./processes.js";
import { journalCommand, lookCommand, parseLook } from "./remote.js";
import { closeLaterArguments, rexCommand } from "./rex.js";
// Every host's deploy runs on this one, as fleet-deploy@<host>.
const DEPLOYS_RUN_ON = "vik";
const PATIENCE_MS = 5 * 60_000;
const READING_PAUSE_S = 10;
// BatchMode: a pane nobody is typing in must fail and say so, not sit at a password prompt.
const SSH = [
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "ServerAliveInterval=15",
    "-o",
    "ServerAliveCountMax=3",
    DEPLOYS_RUN_ON,
];
const state = join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"), "pane");
const logger = getLogger({
    service: "pane",
    version: "0.0.1",
    environment: "local",
    repo: "dev-tools",
    component: "cli",
    sinks: [fileSink(join(state, "pane.log"))],
});
const say = (line) => void process.stdout.write(`${line}\n`);
const unitFor = (target) => `fleet-deploy@${target}.service`;
const rex = rexCommand({
    node: process.execPath,
    script: fileURLToPath(import.meta.url),
    path: process.env.PATH ?? "",
});
async function look(unit) {
    const { status, stdout, stderr } = await run("ssh", [
        ...SSH,
        lookCommand(unit),
    ]);
    const seen = status === 0 ? parseLook(stdout) : undefined;
    if (seen === undefined)
        logger.warn("look.failed", "could not ask the host about its deploy", {
            "madeit.unit": unit,
            "madeit.status": status,
            "madeit.error": stderr.trim(),
        });
    return seen;
}
async function open(target) {
    const opened = await openDeploy(target, rex, fileMemory(join(state, "panes.json")));
    logger.info(`pane.${opened.did}`, "a deploy pane was asked for", {
        "madeit.target": target,
        "madeit.block": opened.block,
    });
    say(opened.did === "kept"
        ? `pane: the ${target} deploy pane is already open and watching, ${opened.here ? "in this tab" : `in another tab, labeled "deploy ${target}"`}`
        : `pane: opened the ${target} deploy pane, ${opened.side === "right" ? "to the right" : "above"}`);
    return 0;
}
async function watch(target, thenClose) {
    const unit = unitFor(target);
    logger.info("watch.started", "watching a deploy", { "madeit.unit": unit });
    const outcome = await followDeploys({ target, unit, from: DEPLOYS_RUN_ON }, {
        look: () => look(unit),
        stream: (where) => lines("ssh", [...SSH, journalCommand(unit, where)]),
        say,
        sleep: (ms) => sleep(ms),
        now: () => Date.now(),
    }, { patienceMs: PATIENCE_MS });
    logger.info("watch.ended", "stopped watching a deploy", {
        "madeit.unit": unit,
        "madeit.outcome": outcome,
    });
    if (outcome === "lost")
        return 1;
    const own = process.env.REX_BLOCK;
    if (thenClose && own !== undefined) {
        say(`pane: closing in ${READING_PAUSE_S} s`);
        // Not a wait in here: while this process lives the pane counts as watching, and a deploy asked
        // for in these seconds would be told so and then lose its pane.
        leaveRunning("sh", closeLaterArguments(own, READING_PAUSE_S));
    }
    return 0;
}
const CHECKS = [
    {
        name: "this shell is in a Rex pane",
        tryNext: "run pane from a terminal inside Rex, or use: pane watch deploy <host>",
        check: async () => {
            const me = await rex.whereAmI();
            const blocks = await rex.blocks(me.window);
            const ours = Object.values(fileMemory(join(state, "panes.json")).read());
            return `${blocks.length} in this tab, so a new one opens ${placement(blocks, me.block, ours)}`;
        },
    },
    {
        name: `${DEPLOYS_RUN_ON} answers over ssh, and has the deploy unit`,
        tryNext: `ssh ${DEPLOYS_RUN_ON} true, and read what it says`,
        check: async () => {
            const seen = await look(unitFor(DEPLOYS_RUN_ON));
            if (seen === undefined)
                throw new Error(`no usable answer; ${join(state, "pane.log")} has what ssh said`);
            return seen.run === undefined
                ? "no deploy running"
                : "a deploy is running";
        },
    },
];
async function main() {
    const command = readCommand(process.argv.slice(2));
    switch (command.do) {
        case "open":
            return open(command.target);
        case "watch":
            return watch(command.target, command.thenClose);
        case "doctor":
            return (await runDoctor(CHECKS, say)) ? 0 : 1;
        case "help":
            say(USAGE);
            return 0;
        case "usage":
            process.stderr.write(`pane: ${command.why}\n\n${USAGE}\n`);
            return 2;
    }
}
try {
    process.exitCode = await main();
}
catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("command.failed", "pane could not do what was asked", {
        "madeit.error": message,
    });
    process.stderr.write(`pane: ${message}\n`);
    process.exitCode = 1;
}
//# sourceMappingURL=main.js.map