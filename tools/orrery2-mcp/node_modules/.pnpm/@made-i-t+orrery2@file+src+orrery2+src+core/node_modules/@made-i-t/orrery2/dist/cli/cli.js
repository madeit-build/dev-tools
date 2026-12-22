"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSTEM = void 0;
exports.parseArgs = parseArgs;
exports.run = run;
exports.connectionFault = connectionFault;
const promises_1 = require("node:fs/promises");
const node_os_1 = require("node:os");
const node_path_1 = require("node:path");
const facts_1 = require("../facts");
const extract_1 = require("../extract/extract");
const observe_1 = require("../observe");
const query_1 = require("../query");
const store_1 = require("../store/store");
const doctor_1 = require("./doctor");
const flake_1 = require("./flake");
const layers_1 = require("./layers");
const pipe_1 = require("./pipe");
const QUERIES = ["stops", "needs", "where", "show"];
// Asked of a host, not of a unit.
const HOST_QUERIES = ["why-red", "dark"];
const USAGE = `usage: orrery2 snapshot [flake]
       orrery2 export [flake] --out <directory> [--against <rev>] [--health ...] [--notes ...]
       orrery2 doctor [flake]
       orrery2 flake [--flake <ref>] [--json]
       orrery2 stops|needs|where|show <thing> [--flake <ref>] [--rev <rev>] [--fresh] [--because] [--json]
       orrery2 why-red|dark <host> [--health-url <Prometheus>] [--health <host>=<sink file>]... [--notes <file>]
       orrery2 note <thing> <words...> --notes <file>
       orrery2 diff <rev> [--rev <rev>] [--host <host>] [--flake <ref>]
       orrery2 hosts [--flake <ref>] [--rev <rev>]

  flake   which flake orrery would use here, what chose it, and its newest snapshot
  hosts   every host, what it runs, how many units it defines, and what is missing
  stops   what goes down with a unit, through requires, binds-to and part-of
  needs   what a unit goes down with: the units it requires, is bound to or is part of
  where   the module that declares a thing
  show    every fact about a thing
  why-red a host's failing checks, grouped under the nearest unit they all need
  dark    units no check is about and no note mentions
  note    append what you know about a thing to the notes file
  diff    what switching from the snapshot at <rev> to the newest one (or the
          one --rev names) would restart, reload, stop, and take down with it

  --health lays a doctor run over the snapshot (a file 'box-doctor --sink' wrote),
  and --notes a notes file. ORRERY_HEALTH (host=file,host=file) and ORRERY_NOTES
  do the same. --health-url, or ORRERY_HEALTH_URL, asks a Prometheus for each
  host's newest run instead; a file named for a host wins. orrery runs nothing on a host and writes nowhere you did not name.

  The flake is the one named, then ORRERY_FLAKE, then the current directory.

  <thing> is a unit as host/name (".service", ".agent" or ".daemon" may be left off), or a host.`;
const VALUED = ["flake", "rev", "out", "notes", "host", "against"];
const SWITCHES = ["json", "because", "fresh"];
// The parsed command line, or what is wrong with it.
function parseArgs(argv) {
    const args = {
        command: "snapshot",
        subject: "",
        flake: undefined,
        rev: undefined,
        host: undefined,
        against: undefined,
        out: undefined,
        health: [],
        healthUrl: undefined,
        notes: undefined,
        text: "",
        json: false,
        because: false,
        fresh: false,
    };
    const positional = [];
    for (let at = 0; at < argv.length; at++) {
        const word = argv[at];
        if (!word.startsWith("--")) {
            positional.push(word);
            continue;
        }
        const equals = word.indexOf("=");
        if (equals > 0) {
            const flag = word.slice(0, equals);
            return [...VALUED, "health", "health-url"].includes(flag.slice(2))
                ? `unknown flag ${flag}; give its value as the next word`
                : `unknown flag ${flag}`;
        }
        const name = word.slice(2);
        if (SWITCHES.includes(name))
            args[name] = true;
        else if (name === "health") {
            const value = argv[++at];
            if (value === undefined)
                return `${word} needs a value`;
            args.health.push(value);
        }
        else if (name === "health-url") {
            const value = argv[++at];
            if (value === undefined)
                return `${word} needs a value`;
            args.healthUrl = value;
        }
        else if (VALUED.includes(name)) {
            const value = argv[++at];
            if (value === undefined)
                return `${word} needs a value`;
            args[name] = value;
        }
        else
            return `unknown flag ${word}`;
    }
    const [command, subject, ...extra] = positional;
    if (command === undefined)
        return "usage";
    // One asks about the tree as it stands and the other about the past.
    if (args.fresh && args.rev !== undefined) {
        return "--fresh evaluates the tree as it stands, so it cannot be combined with --rev";
    }
    // A second word is a typo more often than a question, and answering the
    // first one alone would be answering something nobody asked.
    if (command === "note") {
        if (subject === undefined)
            return "note needs something to be about";
        if (extra.length === 0)
            return "note needs something to say";
        return { ...args, command, subject, text: extra.join(" ") };
    }
    if (command === "hosts" || command === "flake") {
        if (subject !== undefined)
            return `${command} takes nothing to ask about`;
        return { ...args, command };
    }
    if (extra.length > 0)
        return `${(0, facts_1.printable)(command)} takes one thing to ask about, and got ${extra.length + 1}`;
    if (command === "snapshot")
        return { ...args, command, flake: subject ?? args.flake };
    if (command === "diff") {
        if (subject === undefined)
            return "diff needs the revision to compare from";
        return { ...args, command, subject };
    }
    if (command === "export") {
        if (args.out === undefined)
            return "export needs --out <directory>";
        return { ...args, command, flake: subject ?? args.flake };
    }
    if (![...QUERIES, ...HOST_QUERIES].includes(command))
        return `unknown command ${(0, facts_1.printable)(command)}`;
    if (subject === undefined)
        return `${command} needs something to ask about`;
    return { ...args, command: command, subject };
}
const shortRev = (snapshot) => snapshot.dirty ? snapshot.rev : snapshot.rev.slice(0, 7);
// A thing as a person reads it: "caddy.service on vik", or a module's path.
function named(id) {
    const { host, name } = (0, facts_1.parseId)(id);
    return host === null ? name : `${name} on ${host}`;
}
const bare = (value) => (0, facts_1.isId)(value) ? (0, facts_1.parseId)(value).name : String(value);
function since(at, now) {
    const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(at)) / 60_000));
    if (minutes < 120)
        return `${minutes} minutes`;
    const hours = Math.round(minutes / 60);
    return hours < 48 ? `${hours} hours` : `${Math.round(hours / 24)} days`;
}
const age = (snapshot, now) => `${since(snapshot.at, now)} old`;
const count = (many, one, more = `${one}s`) => `${many} ${many === 1 ? one : more}`;
// "bus / bus-drain lag": a check's section and what it asks.
function checkName(check) {
    const { name } = (0, facts_1.parseId)(check);
    const slash = name.indexOf("/");
    return `${name.slice(0, slash)} / ${name.slice(slash + 1)}`;
}
function redText(host, rows) {
    if (rows.length === 0)
        return "";
    const checks = rows.reduce((sum, row) => sum + row.checks.length, 0);
    const groups = rows.map((row) => {
        const heading = row.shared === null
            ? `${row.section ?? "a section"}, a doctor section; orrery matched no unit by name`
            : row.sharedStatus === null
                ? `${bare(row.shared)}, which no check is about`
                : `${bare(row.shared)}, whose own checks say ${row.sharedStatus}`;
        const width = Math.max(...row.checks.map((check) => checkName(check.check).length));
        const lines = row.checks.map((check) => {
            const name = checkName(check.check);
            return check.about.length === 0
                ? `    ${check.status}  ${name}\n`
                : `    ${check.status}  ${name.padEnd(width)}    about ${check.about.map(bare).join(", ")}\n`;
        });
        return `\n  ${heading}\n${lines.join("")}`;
    });
    return `${host}: ${count(checks, "check")} failing or warning, in ${count(rows.length, "group")}\n${groups.join("")}\n`;
}
// One host's changes as lines a person scans: what each unit does, and for
// one that goes with another, with what and whether it comes back.
const SEVERITY = [
    "stops and is removed",
    "stops, then starts",
    "stops with it",
    "restarts",
    "restarts with it",
    "reloads",
    "is started again, never stopped",
    "keeps running on the old definition",
    "is new",
];
const bySeverity = (a, b) => SEVERITY.indexOf(a.effect) - SEVERITY.indexOf(b.effect)
    || (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0);
function diffText(rows) {
    const hosts = new Map();
    for (const row of rows) {
        const host = (0, facts_1.parseId)(row.unit).host ?? "";
        hosts.set(host, [...(hosts.get(host) ?? []), row]);
    }
    return [...hosts]
        .map(([host, changes]) => {
        const own = changes.filter((row) => row.through === null).length;
        const carried = changes.length - own;
        const more = carried === 0
            ? ""
            : `, ${carried} more ${carried === 1 ? "goes" : "go"} with ${own === 1 ? "it" : "them"}`;
        // What goes down first, since that is what a person is looking for.
        const lines = [...changes].sort(bySeverity).map((row) => {
            if (row.effect === "is new")
                return [
                    bare(row.unit),
                    row.comesBack
                        ? "is new; something wants it, so it starts"
                        : "is new; nothing starts it at the switch",
                ];
            if (row.through === null)
                return [bare(row.unit), row.effect];
            const after = row.effect === "restarts with it"
                ? ""
                : row.comesBack
                    ? "; something still wants it, so it starts again"
                    : ", and nothing starts it again";
            return [
                bare(row.unit),
                `${row.effect} (${row.via} ${bare(row.through)})${after}`,
            ];
        });
        return `${host}: ${count(own, "unit changes", "units change")}${more}\n${table(lines)}`;
    })
        .join("\n");
}
const HOST_ANSWERS = {
    "why-red": (v, host) => {
        const answer = (0, query_1.whyRed)(v, host);
        return { answer, text: redText(host, answer.rows) };
    },
    dark: (v, host) => {
        const answer = (0, query_1.dark)(v, host);
        const text = answer.notes.length > 0
            ? ""
            : answer.rows.length === 0
                ? `every unit on ${host} has a check about it or a note.\n`
                : `${count(answer.rows.length, "unit")} on ${host} that no check is about and no note mentions:\n${answer.rows.map((row) => `  ${bare(row.unit)}\n`).join("")}`;
        return { answer, text };
    },
};
function table(rows) {
    const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
    return rows
        .map((row) => `  ${row.map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column]))).join("  ")}\n`)
        .join("");
}
const ANSWERS = {
    stops: (v, id) => {
        const answer = (0, query_1.stops)(v, id);
        const text = answer.rows.length === 0
            ? `nothing requires, binds to or is part of ${named(id)}.\n`
            : `stopping ${named(id)} also stops:\n${table(answer.rows.map((row) => [bare(row.unit), row.via, bare(row.through)]))}`;
        return { answer, text };
    },
    needs: (v, id) => {
        const answer = (0, query_1.needs)(v, id);
        const text = answer.rows.length === 0
            ? `${named(id)} requires nothing.\n`
            : `${named(id)} stops if any of these stop:\n${table(answer.rows.map((row) => [bare(row.unit), "because", bare(row.through), row.via, "it"]))}`;
        return { answer, text };
    },
    where: (v, id) => {
        const answer = (0, query_1.where)(v, id);
        const text = answer.rows.length === 0
            ? ""
            : `${named(id)} is declared in:\n${answer.rows
                .map((row) => {
                const others = row.alsoDeclares.length === 0
                    ? ""
                    : `    also declares: ${row.alsoDeclares.map(bare).join(", ")}\n`;
                return `  ${bare(row.module)}\n${others}`;
            })
                .join("")}`;
        return { answer, text };
    },
    show: (v, id) => {
        const answer = (0, query_1.show)(v, id);
        const text = answer.rows.length === 0
            ? ""
            : `${named(id)}\n${table(answer.rows.map((row) => [
                row.direction === "in" ? `<- ${row.predicate}` : row.predicate,
                bare(row.object),
                `(${row.source})`,
            ]))}`;
        return { answer, text };
    },
};
function sourced(fact) {
    const source = fact.source;
    const where = source.kind === "declared" || source.kind === "inferred"
        ? `${source.kind} at ${source.rev.slice(0, 7)}`
        : `${source.kind} by ${source.by}`;
    return `  ${fact.subject}  ${fact.predicate}  ${String(fact.object)}  (${where})\n`;
}
async function run(world) {
    try {
        return await answer(world);
    }
    catch (error) {
        // The one failure that is the asker's to fix, said as a usage error.
        if (!(error instanceof store_1.AmbiguousRevision))
            throw error;
        world.err(`${error.message}\n`);
        return 2;
    }
}
// Nobody named a flake, and there is none here to fall back to.
const nowhere = async (world, choice) => choice.by === "directory"
    && (await world.read((0, node_path_1.resolve)(choice.ref, "flake.nix"))) === null;
// Only a question health can answer waits on a network: what is declared is
// answered from the snapshot alone.
function liveFor(args) {
    if (args.command === "why-red" || args.command === "dark")
        return { host: args.subject.replace(/^host:/, "") };
    return args.command === "show" || args.command === "export"
        ? "every"
        : "none";
}
async function answerFlake(world, choice, json) {
    const snapshot = await world.load(choice.ref);
    if (snapshot === null && (await nowhere(world, choice))) {
        world.err((0, flake_1.noFlake)(choice));
        return 1;
    }
    if (json) {
        const newest = snapshot === null
            ? null
            : { rev: snapshot.rev, dirty: snapshot.dirty, at: snapshot.at };
        world.out(`${JSON.stringify({ query: "flake", flake: (0, flake_1.flakeName)(choice), chosenBy: choice.by, snapshot: newest }, null, 2)}\n`);
        return 0;
    }
    world.out(table([
        ["flake", (0, flake_1.flakeName)(choice)],
        ["chosen by", flake_1.CHOSEN_BY[choice.by]],
        [
            "snapshot",
            snapshot === null
                ? `none yet; take one with: orrery2 snapshot ${(0, facts_1.cleanFlakeRef)(choice.ref)}`
                : `${shortRev(snapshot)}${snapshot.dirty ? " of an uncommitted tree" : ""}, ${age(snapshot, world.now())}`,
        ],
    ]));
    return 0;
}
async function answer(world) {
    if (world.argv[0] === "doctor") {
        const choice = (0, flake_1.chooseFlake)(world.argv[1], world.env);
        if (choice.by !== "named")
            world.out(`ok    flake: ${(0, flake_1.flakeName)(choice)}, chosen by ${flake_1.CHOSEN_BY[choice.by]}\n`);
        const code = await (0, doctor_1.doctor)(choice.ref, undefined, (line) => {
            world.out(`${line}\n`);
        });
        // Last, because the declared map never depends on an observer.
        const lines = await (0, layers_1.observerLines)(world, { health: [], healthUrl: undefined, notes: undefined }, world.now());
        for (const line of lines)
            world.out(`${line}\n`);
        return lines.some((line) => line.startsWith("fail")) ? 1 : code;
    }
    const parsed = parseArgs(world.argv);
    if (typeof parsed === "string") {
        world.err(parsed === "usage" ? `${USAGE}\n` : `${parsed}\n\n${USAGE}\n`);
        return 2;
    }
    const choice = (0, flake_1.chooseFlake)(parsed.flake, world.env);
    const args = { ...parsed, flake: choice.ref };
    const flake = (0, facts_1.cleanFlakeRef)(args.flake);
    if (args.command === "flake")
        return answerFlake(world, choice, args.json);
    if (args.command === "snapshot") {
        const snapshot = await world.extract(args.flake);
        const path = await world.save(args.flake, snapshot);
        const things = new Set(snapshot.facts.map((fact) => fact.subject)).size;
        world.out(`snapshot ${shortRev(snapshot)}: ${snapshot.facts.length} facts about ${things} things, in ${path}\n`);
        return 0;
    }
    // A note is written to a file the person named. Refused before anything
    // is read, so a missing flag never costs an evaluation.
    const notes = (0, layers_1.notesPath)(world, args);
    if (args.command === "note" && notes === undefined) {
        world.err("note needs --notes <file> or ORRERY_NOTES; orrery has no default place to write\n");
        return 2;
    }
    let snapshot = args.fresh ? null : await world.load(args.flake, args.rev);
    if (snapshot === null && args.fresh) {
        snapshot = await world.extract(args.flake);
        await world.save(args.flake, snapshot);
    }
    if (snapshot === null) {
        world.err((await nowhere(world, choice))
            ? (0, flake_1.noFlake)(choice)
            : args.rev === undefined
                ? (0, flake_1.noSnapshot)(choice)
                : `no snapshot of ${flake} at ${args.rev}. Check that revision out and run: orrery2 snapshot ${flake}\n`);
        return 1;
    }
    if (args.command === "hosts") {
        const v = (0, query_1.view)(snapshot.facts);
        const said = (id, predicate) => (v.about.get(id) ?? []).filter((fact) => fact.predicate === predicate)
            .map((fact) => String(fact.object));
        const rows = [...v.about.keys()]
            .filter((id) => said(id, "is").includes("host"))
            .sort()
            .map((id) => {
            const units = (v.pointingAt.get(id) ?? []).filter((fact) => fact.predicate === "on"
                && (0, facts_1.parseId)(fact.subject).kind === "unit"
                && (0, query_1.defined)(v, fact.subject)).length;
            return [
                (0, facts_1.parseId)(id).name,
                said(id, "platform")[0] ?? "unknown",
                count(units, "unit"),
                said(id, "skipped")
                    .map((gap) => `incomplete: ${gap}`)
                    .join("; "),
            ];
        });
        if (args.json)
            world.out(`${JSON.stringify({ query: "hosts", rows }, null, 2)}\n`);
        else
            world.out(table(rows));
        world.out(`snapshot ${shortRev(snapshot)}${snapshot.dirty ? " of an uncommitted tree" : ""}, ${age(snapshot, world.now())}\n`);
        return 0;
    }
    if (args.command === "diff") {
        const from = await world.load(args.flake, args.subject);
        if (from === null) {
            world.err(`no snapshot of ${flake} at ${(0, facts_1.printable)(args.subject)}. Check that revision out and run: orrery2 snapshot ${flake}\n`);
            return 1;
        }
        if (args.host !== undefined) {
            const hosts = [
                ...new Set([...from.facts, ...snapshot.facts]
                    .filter((fact) => fact.predicate === "is" && fact.object === "host")
                    .map((fact) => (0, facts_1.parseId)(fact.subject).name)),
            ].sort();
            if (!hosts.includes(args.host)) {
                world.err(`no host named ${(0, facts_1.printable)(args.host)} in either snapshot. Hosts: ${hosts.join(", ")}\n`);
                return 2;
            }
        }
        const same = from.rev === snapshot.rev;
        const answer = same
            ? {
                rows: [],
                because: [],
                notes: [
                    `${shortRev(from)} is the snapshot being compared to, so there is nothing to compare. Name the revision to switch to with --rev.`,
                ],
            }
            : (0, query_1.compare)((0, query_1.view)(from.facts), (0, query_1.view)(snapshot.facts), args.host);
        if (args.json) {
            world.out(`${JSON.stringify({ query: "diff", ...answer, from: { rev: from.rev, dirty: from.dirty, at: from.at }, snapshot: { rev: snapshot.rev, dirty: snapshot.dirty, at: snapshot.at } }, null, 2)}\n`);
            return 0;
        }
        // First, so the direction cannot be missed: "newest" is the snapshot
        // taken last, which is not always the later commit.
        if (!same)
            world.out(`switching from ${shortRev(from)} to ${shortRev(snapshot)}\n\n`);
        const text = diffText(answer.rows);
        world.out(text === "" ? "" : `${text}\n`);
        for (const note of answer.notes)
            world.out(`${(0, facts_1.printable)(note)}\n`);
        if (args.because)
            world.out(`because:\n${answer.because.map(sourced).join("")}`);
        world.out(`snapshots: ${shortRev(from)} taken ${since(from.at, world.now())} ago, ${shortRev(snapshot)} taken ${since(snapshot.at, world.now())} ago\n`);
        return 0;
    }
    const layered = await (0, layers_1.loadLayers)(world, args, snapshot, liveFor(args));
    const facts = [...snapshot.facts, ...layered.facts];
    const footer = (host) => {
        world.out(`snapshot ${shortRev(snapshot)}${snapshot.dirty ? " of an uncommitted tree" : ""}, ${age(snapshot, world.now())}\n`);
        for (const layer of layered.layers) {
            if (layer.kind !== "health" || (host !== null && layer.host !== host))
                continue;
            world.out(`doctor on ${layer.host}, seen ${since(layer.at, world.now())} ago${layer.complete ? "" : ", in a run that did not finish"}${layer.unread === 0 ? "" : `, with ${count(layer.unread, "row")} it could not read`}\n`);
        }
    };
    const stamp = {
        snapshot: { rev: snapshot.rev, dirty: snapshot.dirty, at: snapshot.at },
        layers: layered.layers,
    };
    if (args.command === "export") {
        // One file for the map to read. It holds what a snapshot holds, so it is
        // as secrets-adjacent as one and belongs nowhere that is committed.
        const path = `${args.out.replace(/\/+$/, "")}/snapshot.json`;
        // For the map's deploy lens: what switching from that revision to this
        // one would do. Read before anything is written, so a missing snapshot
        // leaves the last good file alone.
        let comparison;
        let compared = "";
        if (args.against !== undefined) {
            const from = await world.load(args.flake, args.against);
            if (from === null) {
                world.err(`no snapshot of ${flake} at ${(0, facts_1.printable)(args.against)}. Check that revision out and run: orrery2 snapshot ${flake}\n`);
                return 1;
            }
            const answer = (0, query_1.compare)((0, query_1.view)(from.facts), (0, query_1.view)(snapshot.facts));
            comparison = {
                from: { rev: from.rev, dirty: from.dirty, at: from.at },
                rows: answer.rows,
                notes: answer.notes,
                compared: answer.compared,
            };
            compared = `, compared against ${shortRev(from)}: ${count(answer.rows.length, "unit")} affected`;
        }
        await world.write(path, JSON.stringify({
            ...snapshot,
            facts,
            layers: layered.layers,
            ...(comparison === undefined ? {} : { comparison }),
        }));
        world.out(`wrote ${path}: snapshot ${shortRev(snapshot)}, ${snapshot.facts.length} facts, ${age(snapshot, world.now())}${compared}\n`);
        return 0;
    }
    const v = (0, query_1.view)(facts);
    if (args.command === "why-red" || args.command === "dark") {
        const host = args.subject.replace(/^host:/, "");
        const { answer, text } = HOST_ANSWERS[args.command](v, host);
        if (args.json) {
            world.out(`${JSON.stringify({ query: args.command, subject: host, ...answer, ...stamp }, null, 2)}\n`);
            return 0;
        }
        world.out(text);
        for (const note of answer.notes)
            world.out(`${(0, facts_1.printable)(note)}\n`);
        if (args.because)
            world.out(`because:\n${answer.because.map(sourced).join("")}`);
        footer(host);
        return 0;
    }
    const found = (0, query_1.resolve)(v, args.subject);
    if (found.length === 0) {
        world.err(`nothing named ${(0, facts_1.printable)(args.subject)} in snapshot ${shortRev(snapshot)}. Try 'orrery2 show <host>' to see what is there.\n`);
        return 2;
    }
    if (found.length > 1) {
        const candidates = found.map((id) => {
            const { host, name } = (0, facts_1.parseId)(id);
            return host === null ? name : `${host}/${name}`;
        });
        world.err(`${(0, facts_1.printable)(args.subject)} names ${found.length} things: ${candidates.join(", ")}. Say which, as host/name.\n`);
        return 2;
    }
    const subject = found[0];
    if (args.command === "note") {
        // A hand-edited file may end without a newline, and a line glued to
        // the last one would lose both notes.
        const held = (await world.read(notes))?.text ?? "";
        const line = (0, observe_1.noteLine)(subject, args.text, world.user(), world.now().toISOString());
        await world.append(notes, held === "" || held.endsWith("\n") ? line : `\n${line}`);
        world.out(`noted on ${named(subject)}, in ${notes}\n`);
        return 0;
    }
    const { answer, text } = ANSWERS[args.command](v, subject);
    if (args.json) {
        world.out(`${JSON.stringify({ query: args.command, subject, ...answer, ...stamp }, null, 2)}\n`);
        return 0;
    }
    world.out(text);
    for (const note of answer.notes)
        world.out(`${note}\n`);
    if (args.because)
        world.out(`because:\n${answer.because.map(sourced).join("")}`);
    footer((0, facts_1.parseId)(subject).host ?? (0, facts_1.parseId)(subject).name);
    return 0;
}
const GET_SECONDS = 5;
// The code says what went wrong in a word. The message under it can be a
// TLS library's internals.
function connectionFault(error) {
    if (error instanceof Error && error.name === "TimeoutError")
        return `no answer in ${GET_SECONDS} seconds`;
    const cause = error
        .cause;
    if (cause?.message === "unexpected redirect")
        return "it redirects elsewhere, and orrery asks only the address given";
    return cause?.code === undefined
        ? "could not connect"
        : `could not connect (${cause.code})`;
}
// One address, asked once. A redirect is refused, so what was configured is
// the only place this ever talks to.
async function getText(url) {
    let response;
    let body;
    try {
        response = await fetch(url, {
            redirect: "error",
            signal: AbortSignal.timeout(GET_SECONDS * 1000),
        });
        body = await response.text();
    }
    catch (error) {
        throw new Error(connectionFault(error));
    }
    if (!response.ok)
        throw new Error(`HTTP ${response.status}`);
    return body;
}
exports.SYSTEM = {
    out: (text) => {
        process.stdout.write(text);
    },
    err: (text) => {
        process.stderr.write(text);
    },
    now: () => new Date(),
    extract: (flake) => (0, extract_1.extract)(flake),
    load: (flake, rev) => (0, store_1.loadSnapshot)((0, store_1.stateDir)(process.env, flake), rev, (line) => {
        process.stderr.write(`skipped: ${line}\n`);
    }),
    save: (flake, snapshot) => (0, store_1.saveSnapshot)((0, store_1.stateDir)(process.env, flake), snapshot),
    write: async (path, text) => {
        await (0, promises_1.mkdir)((0, node_path_1.dirname)(path), { recursive: true });
        await (0, promises_1.writeFile)(path, text, { mode: 0o600 });
    },
    env: process.env,
    read: async (path) => {
        try {
            const [text, { mtime }] = await Promise.all([
                (0, promises_1.readFile)(path, "utf8"),
                (0, promises_1.stat)(path),
            ]);
            return { text, modified: mtime };
        }
        catch {
            return null;
        }
    },
    append: (path, text) => (0, promises_1.appendFile)(path, text),
    get: getText,
    user: () => (0, node_os_1.userInfo)().username,
};
if (require.main === module) {
    (0, pipe_1.quietOnClosedPipe)(process.stdout, (code) => process.exit(code));
    run({ ...exports.SYSTEM, argv: process.argv.slice(2) }).then((code) => {
        process.exitCode = code;
    }, (error) => {
        process.stderr.write(`orrery2 failed: ${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
    });
}
//# sourceMappingURL=cli.js.map