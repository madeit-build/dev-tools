"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.discoverHosts = discoverHosts;
const facts_1 = require("../facts");
const nix_1 = require("./nix");
const defaultEvaluator = (ref, attr, apply) => (0, nix_1.nixEvalOptional)(ref, attr, apply);
const ATTRS = [
    ["nixosConfigurations", "nixos"],
    ["darwinConfigurations", "darwin"],
];
async function discoverHosts(flakeRef, evaluate = defaultEvaluator) {
    const hosts = [];
    for (const [attr, kind] of ATTRS) {
        const names = await evaluate(flakeRef, attr, "builtins.attrNames");
        if (!names)
            continue;
        // Sorted per attribute, so the fleet renders identically on every run.
        // Determinism is what makes a future generation diff readable.
        for (const name of [...names].sort())
            hosts.push({ name, kind });
    }
    if (hosts.length === 0) {
        throw new Error(`no nixosConfigurations or darwinConfigurations in ${(0, facts_1.cleanFlakeRef)(flakeRef)}; `
            + "orrery needs at least one host. Run 'nix flake show' on that flake to see what it exposes.");
    }
    return hosts;
}
//# sourceMappingURL=discover.js.map