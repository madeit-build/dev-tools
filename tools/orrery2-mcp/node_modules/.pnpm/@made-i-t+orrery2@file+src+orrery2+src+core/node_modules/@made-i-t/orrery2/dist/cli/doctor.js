"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSTEM = void 0;
exports.doctor = doctor;
const node_child_process_1 = require("node:child_process");
const node_util_1 = require("node:util");
const facts_1 = require("../facts");
const discover_1 = require("../extract/discover");
const nix_1 = require("../extract/nix");
const store_1 = require("../store/store");
const ROOTS = {
    nixos: "nixosConfigurations",
    darwin: "darwinConfigurations",
};
exports.SYSTEM = {
    nixVersion: async () => (await (0, node_util_1.promisify)(node_child_process_1.execFile)("nix", ["--version"])).stdout.trim(),
    metadata: (flakeRef) => (0, nix_1.flakeMetadata)(flakeRef),
    hosts: (flakeRef) => (0, discover_1.discoverHosts)(flakeRef),
    probe: (flakeRef, host) => (0, nix_1.nixEval)(flakeRef, `${ROOTS[host.kind]}."${host.name}".config.networking.hostName`),
    newest: (flakeRef) => (0, store_1.loadSnapshot)((0, store_1.stateDir)(process.env, flakeRef)),
    now: () => new Date(),
};
const minutes = (from, now) => Math.max(0, Math.round((now.getTime() - Date.parse(from)) / 60_000));
// The things most likely to be wrong, in the order they most often are. The
// first four each make the rest meaningless, so the run stops at the first
// that fails. A stale or absent snapshot is a warning: it is the normal state
// of a tree that has just changed.
async function doctor(flakeRef, deps = exports.SYSTEM, print = console.log) {
    // Host names, revisions and error text all come from outside this program.
    const say = (line) => {
        print((0, facts_1.printable)(line));
    };
    const ok = (what, detail) => {
        say(`ok    ${what}: ${detail}`);
    };
    const fail = (what, detail) => {
        say(`FAIL  ${what}: ${detail}`);
        return 1;
    };
    try {
        ok("nix on PATH", await deps.nixVersion());
    }
    catch {
        return fail("nix on PATH", "nix did not run. Install Nix, or open a shell that has it on PATH.");
    }
    let metadata;
    try {
        metadata = await deps.metadata(flakeRef);
        ok("flake resolves", metadata.revision
            ? `at ${metadata.revision.slice(0, 7)}`
            : "an uncommitted tree");
    }
    catch {
        return fail("flake resolves", `${(0, facts_1.cleanFlakeRef)(flakeRef)} did not resolve. Point at the directory that holds flake.nix, which is not always the repository root.`);
    }
    let hosts;
    try {
        hosts = await deps.hosts(flakeRef);
        ok("hosts discoverable", hosts.map((host) => `${host.name} (${host.kind})`).join(", "));
    }
    catch {
        return fail("hosts discoverable", "the flake has no nixosConfigurations or darwinConfigurations. Run 'nix flake show' on it to see what it exposes.");
    }
    try {
        await deps.probe(flakeRef, hosts[0]);
        ok("probe evaluation", `${hosts[0].name} evaluates`);
    }
    catch {
        return fail("probe evaluation", `${hosts[0].name} did not evaluate. Run 'nix eval' on its config.networking.hostName to see the error.`);
    }
    try {
        const snapshot = await deps.newest(flakeRef);
        if (snapshot === null) {
            say("warn  newest snapshot: none yet. Run: orrery2 snapshot <flake>");
            return 0;
        }
        const named = `${snapshot.dirty ? snapshot.rev : snapshot.rev.slice(0, 7)}, ${minutes(snapshot.at, deps.now())} minutes old`;
        if (metadata.revision === snapshot.rev)
            ok("newest snapshot", `${named}, matches the tree`);
        else
            say(`warn  newest snapshot: ${named}, and the tree is at ${metadata.revision ? metadata.revision.slice(0, 7) : "uncommitted work"}. Run: orrery2 snapshot <flake>`);
        return 0;
    }
    catch (error) {
        return fail("newest snapshot", error instanceof Error ? error.message : String(error));
    }
}
//# sourceMappingURL=doctor.js.map