"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.noFlake = exports.CHOSEN_BY = exports.flakeName = void 0;
exports.filled = filled;
exports.configuredFlake = configuredFlake;
exports.chooseFlake = chooseFlake;
exports.noSnapshot = noSnapshot;
const node_path_1 = require("node:path");
const facts_1 = require("../facts");
// A setting nobody filled reaches a program as nothing, as blanks, or as the
// placeholder itself, depending on who started it. All three are no setting.
function filled(setting) {
    const value = setting?.trim() ?? "";
    return value === "" || value.startsWith("${") ? null : value;
}
function configuredFlake(argument, env) {
    return filled(argument) ?? filled(env.ORRERY_FLAKE);
}
// The setting comes before the directory, so an answer does not change with
// where the asker happens to stand.
function chooseFlake(named, env) {
    if (named !== undefined)
        return { ref: named, by: "named" };
    const configured = configuredFlake(undefined, env);
    return configured === null
        ? { ref: ".", by: "directory" }
        : { ref: configured, by: "environment" };
}
// The flake as a person reads it: "." says nothing about which directory.
const flakeName = (choice) => (0, facts_1.cleanFlakeRef)(choice.by === "directory" ? (0, node_path_1.resolve)(choice.ref) : choice.ref);
exports.flakeName = flakeName;
exports.CHOSEN_BY = {
    named: "--flake",
    environment: "ORRERY_FLAKE",
    directory: "the current directory; no --flake, and ORRERY_FLAKE is not set",
};
const noFlake = (choice) => `no flake was named, and the current directory, ${(0, exports.flakeName)(choice)}, has no flake.nix. Name the fleet's flake with --flake <ref>, or set ORRERY_FLAKE.\n`;
exports.noFlake = noFlake;
function noSnapshot(choice) {
    const ref = (0, facts_1.cleanFlakeRef)(choice.ref);
    const take = `Take one with: orrery2 snapshot ${ref}`;
    switch (choice.by) {
        case "named":
            return `no snapshot for ${ref} yet. ${take}\n`;
        case "environment":
            return `no snapshot for ${ref}, set by ORRERY_FLAKE, yet. ${take}\n`;
        case "directory":
            return `no snapshot for the current directory, ${(0, exports.flakeName)(choice)}, yet. ${take} To ask about another flake, use --flake <ref> or set ORRERY_FLAKE.\n`;
    }
}
//# sourceMappingURL=flake.js.map