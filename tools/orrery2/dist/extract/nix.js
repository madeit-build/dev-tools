"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NixError = void 0;
exports.classifyNixError = classifyNixError;
exports.buildEvalArgs = buildEvalArgs;
exports.nixEval = nixEval;
exports.nixEvalOptional = nixEvalOptional;
exports.flakeMetadata = flakeMetadata;
const node_child_process_1 = require("node:child_process");
const node_util_1 = require("node:util");
const run = (0, node_util_1.promisify)(node_child_process_1.execFile);
class NixError extends Error {
    kind;
    attrPath;
    stderr;
    constructor(kind, message, attrPath, stderr) {
        super(message);
        this.kind = kind;
        this.attrPath = attrPath;
        this.stderr = stderr;
        this.name = "NixError";
    }
}
exports.NixError = NixError;
// Matched against real nix stderr, captured 2026-08-21 rather than recalled.
// Order matters: the first hit wins, so specific patterns sit above general.
//
// The absent-attribute case is the one worth reading carefully. Nix does NOT
// say "attribute 'x' missing" for a flake output; it says the flake "does not
// provide attribute 'packages.<system>.x', 'legacyPackages.<system>.x' or 'x'".
// Classifying that phrase as a bad flake ref would make every Linux-only flake
// (no darwinConfigurations) fail discovery instead of skipping the attribute.
const PATTERNS = [
    [/does not provide attribute|attribute '[^']+' missing/i, "missing-attr"],
    [
        /cannot coerce|is not allowed to refer to|derivationStrict/i,
        "not-serializable",
    ],
    [
        /cannot find flake|unable to download|Could not find source file|getting status of/i,
        "bad-flake-ref",
    ],
];
function classifyNixError(stderr) {
    for (const [re, kind] of PATTERNS)
        if (re.test(stderr))
            return kind;
    return "eval-error";
}
// Both flags on every call. Evaluating a flake can otherwise rewrite
// flake.lock, and a tool that dirties the tree it inspects is a defect.
function buildEvalArgs(flakeRef, attrPath, apply) {
    const args = [
        "eval",
        "--json",
        "--read-only",
        "--no-write-lock-file",
        `${flakeRef}#${attrPath}`,
    ];
    if (apply)
        args.push("--apply", apply);
    return args;
}
const DEFAULT_TIMEOUT_MS = 300_000;
// A full systemd.services projection on the real box returns well over a
// megabyte, so the default 1MB execFile buffer is not enough.
const MAX_BUFFER = 64 * 1024 * 1024;
async function nixEval(flakeRef, attrPath, apply, opts = {}) {
    const args = buildEvalArgs(flakeRef, attrPath, apply);
    try {
        const { stdout } = await run("nix", args, {
            timeout: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
            maxBuffer: MAX_BUFFER,
            cwd: opts.cwd,
        });
        return JSON.parse(stdout);
    }
    catch (err) {
        const e = err;
        if (e.code === "ENOENT") {
            throw new NixError("nix-not-found", "nix is not on PATH", attrPath, "");
        }
        if (e.killed) {
            throw new NixError("timeout", `evaluation of ${attrPath} timed out`, attrPath, e.stderr ?? "");
        }
        const stderr = e.stderr ?? "";
        throw new NixError(classifyNixError(stderr), `evaluation of ${attrPath} failed`, attrPath, stderr);
    }
}
// For attributes that legitimately may not exist. A flake with no Macs has no
// darwinConfigurations, and that is not an error.
async function nixEvalOptional(flakeRef, attrPath, apply, opts = {}) {
    try {
        return await nixEval(flakeRef, attrPath, apply, opts);
    }
    catch (err) {
        if (err instanceof NixError && err.kind === "missing-attr")
            return null;
        throw err;
    }
}
// nix flake metadata does NOT accept --read-only. Verified 2026-08-21 against
// `nix flake metadata --help`. Do not share a flag builder with nixEval.
async function flakeMetadata(flakeRef, opts = {}) {
    const args = [
        "flake",
        "metadata",
        "--json",
        "--no-write-lock-file",
        flakeRef,
    ];
    try {
        const { stdout } = await run("nix", args, {
            timeout: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
            maxBuffer: MAX_BUFFER,
            cwd: opts.cwd,
        });
        return JSON.parse(stdout);
    }
    catch (err) {
        const e = err;
        if (e.code === "ENOENT")
            throw new NixError("nix-not-found", "nix is not on PATH", "<metadata>", "");
        throw new NixError(classifyNixError(e.stderr ?? ""), "flake metadata failed", "<metadata>", e.stderr ?? "");
    }
}
//# sourceMappingURL=nix.js.map