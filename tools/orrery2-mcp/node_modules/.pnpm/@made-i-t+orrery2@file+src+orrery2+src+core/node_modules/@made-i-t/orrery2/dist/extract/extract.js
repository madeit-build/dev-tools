"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSTEM = void 0;
exports.extract = extract;
const node_crypto_1 = require("node:crypto");
const facts_1 = require("../facts");
const registry_1 = require("../rules/registry");
const discover_1 = require("./discover");
const nix_1 = require("./nix");
exports.SYSTEM = {
    hosts: (flakeRef) => (0, discover_1.discoverHosts)(flakeRef),
    metadata: (flakeRef) => (0, nix_1.flakeMetadata)(flakeRef),
    evaluate: (flakeRef, attrPath, apply) => (0, nix_1.nixEval)(flakeRef, attrPath, apply),
    now: () => new Date(),
    log: (event, fields) => {
        process.stderr.write(`${JSON.stringify({ event, ...fields })}\n`);
    },
};
const ROOTS = {
    nixos: "nixosConfigurations",
    darwin: "darwinConfigurations",
};
function revisionOf(metadata) {
    if (metadata.revision)
        return { rev: metadata.revision, dirty: false };
    // The tree's own hash, shortened and made filename-safe. Two different
    // uncommitted states get two snapshots; the same state gets the same one.
    const contents = metadata.locked?.narHash ?? metadata.dirtyRevision ?? "unknown";
    return {
        rev: `dirty-${(0, node_crypto_1.createHash)("sha256").update(contents).digest("hex").slice(0, 16)}`,
        dirty: true,
    };
}
async function extract(flakeRef, deps = exports.SYSTEM) {
    const metadata = await deps.metadata(flakeRef);
    const { rev, dirty } = revisionOf(metadata);
    const source = { kind: "declared", rev };
    const facts = [];
    const found = await deps.hosts(flakeRef);
    // An id is "<kind>:<host>/<name>", so a host with no name, or with a slash
    // in it, cannot be told apart from another. It is left out and counted.
    const hosts = found.filter((host) => host.name !== "" && !host.name.includes("/"));
    if (hosts.length < found.length) {
        facts.push({
            subject: (0, facts_1.fleetId)(),
            predicate: "skipped",
            object: `${found.length - hosts.length} hosts have a name that cannot be part of an id (empty, or holding a slash)`,
            source,
        });
    }
    await Promise.all(hosts.map(async (host) => {
        const id = (0, facts_1.hostId)(host.name);
        facts.push({ subject: id, predicate: "is", object: "host", source });
        facts.push({
            subject: id,
            predicate: "platform",
            object: host.kind,
            source,
        });
        const rules = registry_1.RULES.filter((rule) => rule.platform === host.kind);
        if (rules.length === 0) {
            facts.push({
                subject: id,
                predicate: "skipped",
                object: `no rules for ${host.kind} yet`,
                source,
            });
            return;
        }
        await Promise.all(rules.map(async (rule) => {
            const attrPath = [
                `${ROOTS[host.kind]}."${host.name}"`,
                rule.reads.root,
                ...(rule.reads.attr ? [rule.reads.attr] : []),
            ].join(".");
            try {
                const derived = rule.derive(host.name, (await deps.evaluate(flakeRef, attrPath, rule.reads.apply)), rev, metadata.path ?? null);
                facts.push(...derived);
                deps.log("rule.done", {
                    rule: rule.name,
                    host: host.name,
                    facts: derived.length,
                });
            }
            catch (error) {
                // Only the kind: an evaluation error's text can quote any part of the
                // config. The run goes on, and the gap is a fact a query can show.
                const kind = error instanceof nix_1.NixError ? error.kind : "rule-error";
                facts.push({
                    subject: id,
                    predicate: "skipped",
                    object: `${rule.name}: ${kind}`,
                    source,
                });
                deps.log("rule.failed", {
                    rule: rule.name,
                    host: host.name,
                    kind,
                    hint: `run: nix eval --json '<flake>#${attrPath}' --apply '<the ${rule.name} rule's projection>' to see the error`,
                });
            }
        }));
    }));
    const once = new Map(facts.map(facts_1.sanitizeFact).map((fact) => [(0, facts_1.factKey)(fact), fact]));
    return {
        rev,
        dirty,
        flake: (0, facts_1.cleanFlakeRef)(flakeRef),
        at: deps.now().toISOString(),
        facts: [...once.values()].sort(facts_1.compareFacts),
    };
}
//# sourceMappingURL=extract.js.map