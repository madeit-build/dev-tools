"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notesPath = void 0;
exports.sinkPaths = sinkPaths;
exports.loadLayers = loadLayers;
exports.observerLines = observerLines;
const facts_1 = require("../facts");
const observe_1 = require("../observe");
const query_1 = require("../query");
const notesPath = (reader, sources) => sources.notes ?? (reader.env.ORRERY_NOTES || undefined);
exports.notesPath = notesPath;
// Where each host's sink is: the environment, then the flags, so a flag wins.
function sinkPaths(reader, sources) {
    const paths = new Map();
    const fromEnv = (reader.env.ORRERY_HEALTH ?? "").split(",")
        .filter((spec) => spec.trim() !== "");
    for (const spec of [...fromEnv, ...sources.health]) {
        const equals = spec.indexOf("=");
        if (equals <= 0 || equals === spec.length - 1) {
            reader.err(`skipped: --health ${(0, facts_1.printable)(spec)} is not host=file\n`);
            continue;
        }
        paths.set(spec.slice(0, equals).trim(), spec.slice(equals + 1).trim());
    }
    return paths;
}
// The files a person named, as facts. Anything unreadable is said on stderr
// and left out; the declared answer never waits on an observer.
async function loadLayers(reader, sources, snapshot) {
    const declared = (0, query_1.view)(snapshot.facts);
    const facts = [];
    const layers = [];
    for (const [host, path] of sinkPaths(reader, sources)) {
        if (!(0, query_1.defined)(declared, (0, facts_1.hostId)(host))) {
            reader.err(`skipped: health for ${(0, facts_1.printable)(host)}: no host by that name in this snapshot\n`);
            continue;
        }
        const file = await reader.read(path);
        if (file === null) {
            reader.err(`skipped: health for ${host}: cannot read ${(0, facts_1.printable)(path)}\n`);
            continue;
        }
        const at = file.modified.toISOString();
        const seen = (0, observe_1.readSink)(file.text, host, at);
        for (const problem of seen.problems)
            reader.err(`skipped: health for ${host}, ${problem}\n`);
        facts.push(...seen.facts, ...(0, observe_1.inferChecks)(declared, seen.facts, snapshot.rev));
        layers.push({
            kind: "health",
            host,
            at,
            complete: seen.complete,
            unread: seen.unread,
        });
    }
    const path = (0, exports.notesPath)(reader, sources);
    if (path !== undefined) {
        const file = await reader.read(path);
        // No notes file yet is the day-one state, not a fault.
        const noted = (0, observe_1.readNotes)(file?.text ?? "");
        for (const problem of noted.problems)
            reader.err(`skipped: notes, ${problem}\n`);
        facts.push(...noted.facts);
        if (file !== null)
            layers.push({ kind: "notes", count: noted.facts.length });
    }
    return { facts, layers };
}
function ago(at, now) {
    const minutes = Math.max(0, Math.round((now.getTime() - at.getTime()) / 60_000));
    if (minutes < 120)
        return `${minutes} minutes ago`;
    const hours = Math.round(minutes / 60);
    return hours < 48
        ? `${hours} hours ago`
        : `${Math.round(hours / 24)} days ago`;
}
// Whether each observer's source can be read, and how old it is. Nothing
// configured is fine: the declared map never needs an observer.
async function observerLines(reader, sources, now) {
    const lines = [];
    const sinks = sinkPaths(reader, sources);
    if (sinks.size === 0)
        lines.push("ok    health: no sink configured (--health host=file or ORRERY_HEALTH)");
    for (const [host, path] of sinks) {
        const file = await reader.read(path);
        if (file === null) {
            lines.push(`fail  health for ${host}: cannot read ${path}. Point it at a file 'box-doctor --sink <file>' wrote`);
            continue;
        }
        const seen = (0, observe_1.readSink)(file.text, host, file.modified.toISOString());
        const checks = seen.facts.filter((fact) => fact.predicate === "health").length;
        const finished = seen.complete;
        const unread = seen.problems.length === 0
            ? ""
            : `, ${seen.problems.length} lines it could not read`;
        lines.push(`${finished && unread === "" ? "ok  " : "warn"}  health for ${host}: ${checks} checks${unread}, seen ${ago(file.modified, now)}${finished ? "" : ", in a run that did not finish"}`);
    }
    const path = (0, exports.notesPath)(reader, sources);
    if (path === undefined)
        return [
            ...lines,
            "ok    notes: no file configured (--notes or ORRERY_NOTES)",
        ];
    const file = await reader.read(path);
    if (file === null)
        return [
            ...lines,
            `ok    notes: ${path} does not exist yet; 'orrery2 note' will create it`,
        ];
    const noted = (0, observe_1.readNotes)(file.text);
    return [
        ...lines,
        noted.problems.length === 0
            ? `ok    notes: ${noted.facts.length} notes, in ${path}`
            : `warn  notes: ${noted.facts.length} notes, ${noted.problems.length} lines that are not notes, in ${path}`,
    ];
}
//# sourceMappingURL=layers.js.map