"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notesPath = void 0;
exports.sinkPaths = sinkPaths;
exports.loadLayers = loadLayers;
exports.observerLines = observerLines;
const facts_1 = require("../facts");
const observe_1 = require("../observe");
const query_1 = require("../query");
const flake_1 = require("./flake");
const healthUrl = (reader, sources) => (0, flake_1.filled)(sources.healthUrl) ?? (0, flake_1.filled)(reader.env.ORRERY_HEALTH_URL);
const TRY_NEXT = "Check that it is a Prometheus and this machine can reach it, or pass --health <host>=<sink file>";
// Every host's newest run, or what to say about not having them.
async function liveRuns(reader, address) {
    let query;
    try {
        query = (0, observe_1.liveQuery)(address);
    }
    catch (error) {
        return { why: `live health: ${error.message}` };
    }
    const said = `live health from ${query.slice(0, query.indexOf("/api/v1/query"))}`;
    try {
        return { said, ...(0, observe_1.readLive)(await reader.get(query)) };
    }
    catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        return { why: `${said}: ${(0, facts_1.printable)(why)}. ${TRY_NEXT}` };
    }
}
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
async function loadLayers(reader, sources, snapshot, 
// Whose live health the question is about: one host, every host, or none.
live) {
    const declared = (0, query_1.view)(snapshot.facts);
    const facts = [];
    const layers = [];
    const lay = (host, at, seen) => {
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
    };
    const files = sinkPaths(reader, sources);
    for (const [host, path] of files) {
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
        lay(host, at, (0, observe_1.readSink)(file.text, host, at));
    }
    // A file somebody named is the run they asked about, so live health never
    // stands in for one, readable or not.
    const address = healthUrl(reader, sources);
    const wanted = live !== "none" && !(live !== "every" && files.has(live.host));
    if (address !== null && wanted) {
        const answer = await liveRuns(reader, address);
        if ("why" in answer)
            reader.err(`skipped: ${answer.why}\n`);
        else {
            for (const [host, seen] of answer.runs) {
                if (files.has(host) || !(0, query_1.defined)(declared, (0, facts_1.hostId)(host)))
                    continue;
                if (live === "every" || live.host === host)
                    lay(host, seen.at, seen);
            }
            if (live !== "every"
                && (0, query_1.defined)(declared, (0, facts_1.hostId)(live.host))
                && !answer.runs.has(live.host))
                reader.err(`skipped: live health for ${live.host}: no doctor run in the last ${observe_1.LIVE_WINDOW_WORDS}\n`);
        }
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
async function liveLine(reader, address, now) {
    const answer = await liveRuns(reader, address);
    if ("why" in answer)
        return `fail  ${answer.why}`;
    const { said } = answer;
    if (answer.runs.size === 0)
        return `warn  ${said}: no host sent a doctor run in the last ${observe_1.LIVE_WINDOW_WORDS}. Check that net_check carries a host label there`;
    const runs = [...answer.runs].sort(([a], [b]) => (a < b ? -1 : 1));
    const each = runs.map(([host, seen]) => {
        const checks = seen.facts.filter((fact) => fact.predicate === "health").length;
        return `${(0, facts_1.printable)(host)} ${checks} ${checks === 1 ? "check" : "checks"}, seen ${ago(new Date(seen.at), now)}${seen.complete ? "" : ", in a run that did not finish"}`;
    });
    const whole = runs.every(([, seen]) => seen.complete && seen.unread === 0);
    return `${whole ? "ok  " : "warn"}  ${said}: ${each.join("; ")}`;
}
// Whether each observer's source can be read, and how old it is. Nothing
// configured is fine: the declared map never needs an observer.
async function observerLines(reader, sources, now) {
    const lines = [];
    const sinks = sinkPaths(reader, sources);
    const address = healthUrl(reader, sources);
    if (sinks.size === 0 && address === null)
        lines.push("ok    health: none configured (--health host=file, ORRERY_HEALTH or ORRERY_HEALTH_URL)");
    if (address !== null)
        lines.push(await liveLine(reader, address, now));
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