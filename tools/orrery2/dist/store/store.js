"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AmbiguousRevision = void 0;
exports.stateDir = stateDir;
exports.saveSnapshot = saveSnapshot;
exports.loadSnapshot = loadSnapshot;
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:fs/promises");
const node_path_1 = require("node:path");
const facts_1 = require("../facts");
// Which flake this is, whatever revision or branch of it was asked for:
// snapshots of one flake sit side by side so one can be compared to another.
// A path is resolved, since "." means a different flake in each directory. A
// URL is not, and loses the two parameters that pick a moment in it.
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// Nix takes a flake named by its flake.nix as the directory holding it, so
// both names are one flake here too.
function local(...parts) {
    const path = (0, node_path_1.resolve)(...parts);
    return (0, node_path_1.basename)(path) === "flake.nix" ? (0, node_path_1.dirname)(path) : path;
}
function identity(flakeRef) {
    const [whole = ""] = flakeRef.split("#");
    if (!SCHEME.test(whole))
        return local(whole);
    const [base = "", query = ""] = whole.split("?");
    const pairs = query.split("&").filter((pair) => pair !== "");
    // A flake on this machine is one flake whether it is named by path, by
    // `path:`, or as a directory of a local git repository.
    if (base.startsWith("path:"))
        return local(base.slice("path:".length));
    if (base.startsWith("git+file://")) {
        const dir = pairs.find((pair) => pair.startsWith("dir="))?.slice("dir=".length) ?? "";
        return local(base.slice("git+file://".length), dir);
    }
    const kept = pairs.filter((pair) => !/^(rev|ref)=/.test(pair)).sort();
    const trimmed = base.replace(/\/+$/, "");
    return kept.length === 0 ? trimmed : `${trimmed}?${kept.join("&")}`;
}
// A snapshot is a projection of an evaluated system config, so it is treated
// as secrets-adjacent: under the user's state directory, keyed by a hash of
// the flake's path, and never inside the flake it describes.
//
// Never guessed. With no absolute base this would resolve against the
// current directory, which is usually the flake being inspected.
function stateDir(env, flakeRef) {
    const base = env.XDG_STATE_HOME || (env.HOME ? (0, node_path_1.join)(env.HOME, ".local", "state") : "");
    if (base === "")
        throw new Error("orrery keeps snapshots under HOME or XDG_STATE_HOME, and neither is set");
    if (!(0, node_path_1.isAbsolute)(base))
        throw new Error(`orrery keeps snapshots under an absolute path, and the state directory is ${base}`);
    const key = (0, node_crypto_1.createHash)("sha256").update(identity(flakeRef))
        .digest("hex")
        .slice(0, 16);
    return (0, node_path_1.join)(base, "orrery", key);
}
const fileOf = (dir, rev) => (0, node_path_1.join)(dir, `${rev}.jsonl`);
// One header line, then one line per fact: a snapshot diffs and greps as
// text. Written beside its final name and moved into place, so a run that is
// interrupted leaves the last good snapshot and no half of a new one.
async function saveSnapshot(dir, snapshot) {
    await (0, promises_1.mkdir)(dir, { recursive: true, mode: 0o700 });
    const { facts, ...rest } = snapshot;
    const header = { orrery: 1, ...rest, facts: facts.length };
    const path = fileOf(dir, snapshot.rev);
    const partial = `${path}.${process.pid}.partial`;
    await (0, promises_1.writeFile)(partial, [header, ...facts].map((line) => JSON.stringify(line)).join("\n") + "\n", { mode: 0o600 });
    await (0, promises_1.rename)(partial, path);
    return path;
}
async function read(path) {
    const [first, ...rest] = (await (0, promises_1.readFile)(path, "utf8")).trimEnd().split("\n");
    const refuse = (line, why) => {
        throw new Error(`${path} is not a snapshot orrery can read: line ${line}: ${why}. Take a new one with 'orrery2 snapshot <flake>'.`);
    };
    let header;
    try {
        header = JSON.parse(first ?? "");
    }
    catch {
        return refuse(1, "not JSON");
    }
    if (header === null || header.orrery !== 1 || typeof header.rev !== "string")
        refuse(1, "no orrery header");
    const facts = rest.map((line, at) => {
        let fact;
        try {
            fact = JSON.parse(line);
        }
        catch {
            return refuse(at + 2, "not JSON");
        }
        const problem = (0, facts_1.checkFact)(fact);
        return problem === null ? fact : refuse(at + 2, problem);
    });
    // A file cut short still parses line by line. The header says how many
    // facts were written, so a truncated snapshot is refused and not believed.
    if (facts.length !== header.facts)
        refuse(1, `it holds ${facts.length} facts and its header says ${header.facts}`);
    return {
        rev: header.rev,
        dirty: header.dirty,
        flake: header.flake,
        at: header.at,
        facts,
    };
}
// The named revision, or the newest snapshot when none is named.
//
// A named snapshot that cannot be read is an error. When looking for the
// newest, one unreadable file must not take every query down with it, so it
// is skipped and `warn` is told which.
// A short revision that could be any of several. Safe to say to anybody:
// it holds revisions and nothing else.
class AmbiguousRevision extends Error {
    asked;
    candidates;
    constructor(asked, candidates) {
        super(`${asked} begins ${candidates.length} snapshots: ${candidates
            .map((rev) => rev.slice(0, Math.max(12, asked.length + 4)))
            .join(", ")}. Give more of it.`);
        this.asked = asked;
        this.candidates = candidates;
        this.name = "AmbiguousRevision";
    }
}
exports.AmbiguousRevision = AmbiguousRevision;
async function loadSnapshot(dir, rev, warn = () => { }) {
    let names;
    try {
        names = (await (0, promises_1.readdir)(dir)).filter((name) => name.endsWith(".jsonl"));
    }
    catch {
        return null;
    }
    if (rev !== undefined) {
        if (names.includes(`${rev}.jsonl`))
            return read(fileOf(dir, rev));
        // People name a revision by how it starts. Four characters is git's own
        // floor for an abbreviation.
        const begun = rev.length < 4 ? [] : names.filter((name) => name.startsWith(rev));
        if (begun.length > 1)
            throw new AmbiguousRevision(rev, begun.map((name) => name.slice(0, -".jsonl".length)).sort());
        return begun.length === 1 ? read((0, node_path_1.join)(dir, begun[0])) : null;
    }
    const readable = [];
    for (const name of names) {
        try {
            readable.push(await read((0, node_path_1.join)(dir, name)));
        }
        catch (error) {
            warn(error instanceof Error ? error.message : String(error));
        }
    }
    return readable.sort((a, b) => (a.at < b.at ? 1 : -1))[0] ?? null;
}
//# sourceMappingURL=store.js.map