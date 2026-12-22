import { appendFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, resolve as resolvePath } from "node:path";
import {
  cleanFlakeRef,
  isId,
  parseId,
  printable,
  type Fact,
  type Id,
} from "../facts";
import { extract, type Snapshot } from "../extract/extract";
import { noteLine } from "../observe";
import {
  compare,
  dark,
  needs,
  resolve,
  show,
  stops,
  defined,
  view,
  where,
  whyRed,
  type Answer,
  type Change,
  type RedGroup,
  type View,
} from "../query";
import {
  AmbiguousRevision,
  loadSnapshot,
  saveSnapshot,
  stateDir,
} from "../store/store";
import { doctor } from "./doctor";
import {
  CHOSEN_BY,
  chooseFlake,
  flakeName,
  noFlake,
  noSnapshot,
  type Choice,
} from "./flake";
import { loadLayers, notesPath, observerLines } from "./layers";
import { quietOnClosedPipe } from "./pipe";

const QUERIES = ["stops", "needs", "where", "show"] as const;
type Query = (typeof QUERIES)[number];
// Asked of a host, not of a unit.
const HOST_QUERIES = ["why-red", "dark"] as const;
type HostQuery = (typeof HOST_QUERIES)[number];
type Command =
  | Query
  | HostQuery
  | "snapshot"
  | "export"
  | "note"
  | "diff"
  | "hosts"
  | "flake";

export interface Args {
  command: Command;
  subject: string;
  // Undefined when the command line names none.
  flake: string | undefined;
  rev: string | undefined;
  // For diff: the one host to compare.
  host: string | undefined;
  // For export: the revision the map's deploy lens compares against.
  against: string | undefined;
  out: string | undefined;
  // One "host=file" for each doctor sink to lay over the snapshot.
  health: string[];
  healthUrl: string | undefined;
  notes: string | undefined;
  // What a note says.
  text: string;
  json: boolean;
  because: boolean;
  fresh: boolean;
}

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

const VALUED = ["flake", "rev", "out", "notes", "host", "against"] as const;
const SWITCHES = ["json", "because", "fresh"] as const;

// The parsed command line, or what is wrong with it.
export function parseArgs(argv: string[]): Args | string {
  const args: Args = {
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
  const positional: string[] = [];
  for (let at = 0; at < argv.length; at++) {
    const word = argv[at]!;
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
    if ((SWITCHES as readonly string[]).includes(name))
      args[name as (typeof SWITCHES)[number]] = true;
    else if (name === "health") {
      const value = argv[++at];
      if (value === undefined) return `${word} needs a value`;
      args.health.push(value);
    } else if (name === "health-url") {
      const value = argv[++at];
      if (value === undefined) return `${word} needs a value`;
      args.healthUrl = value;
    } else if ((VALUED as readonly string[]).includes(name)) {
      const value = argv[++at];
      if (value === undefined) return `${word} needs a value`;
      args[name as (typeof VALUED)[number]] = value;
    } else return `unknown flag ${word}`;
  }
  const [command, subject, ...extra] = positional;
  if (command === undefined) return "usage";
  // One asks about the tree as it stands and the other about the past.
  if (args.fresh && args.rev !== undefined) {
    return "--fresh evaluates the tree as it stands, so it cannot be combined with --rev";
  }
  // A second word is a typo more often than a question, and answering the
  // first one alone would be answering something nobody asked.
  if (command === "note") {
    if (subject === undefined) return "note needs something to be about";
    if (extra.length === 0) return "note needs something to say";
    return { ...args, command, subject, text: extra.join(" ") };
  }
  if (command === "hosts" || command === "flake") {
    if (subject !== undefined) return `${command} takes nothing to ask about`;
    return { ...args, command };
  }
  if (extra.length > 0)
    return `${printable(command)} takes one thing to ask about, and got ${extra.length + 1}`;
  if (command === "snapshot")
    return { ...args, command, flake: subject ?? args.flake };
  if (command === "diff") {
    if (subject === undefined) return "diff needs the revision to compare from";
    return { ...args, command, subject };
  }
  if (command === "export") {
    if (args.out === undefined) return "export needs --out <directory>";
    return { ...args, command, flake: subject ?? args.flake };
  }
  if (![...QUERIES, ...HOST_QUERIES].includes(command as Query))
    return `unknown command ${printable(command)}`;
  if (subject === undefined) return `${command} needs something to ask about`;
  return { ...args, command: command as Query | HostQuery, subject };
}

// What the command line reaches outside itself for.
export interface World {
  argv: string[];
  out(text: string): void;
  err(text: string): void;
  now(): Date;
  extract(flake: string): Promise<Snapshot>;
  load(flake: string, rev?: string): Promise<Snapshot | null>;
  save(flake: string, snapshot: Snapshot): Promise<string>;
  write(path: string, text: string): Promise<void>;
  env: Record<string, string | undefined>;
  // A file a person named, and when it was last written. Null when it
  // cannot be read.
  read(path: string): Promise<{ text: string; modified: Date } | null>;
  append(path: string, text: string): Promise<void>;
  get(url: string): Promise<string>;
  user(): string;
}

const shortRev = (snapshot: Snapshot): string =>
  snapshot.dirty ? snapshot.rev : snapshot.rev.slice(0, 7);

// A thing as a person reads it: "caddy.service on vik", or a module's path.
function named(id: Id): string {
  const { host, name } = parseId(id);
  return host === null ? name : `${name} on ${host}`;
}
const bare = (value: Fact["object"]): string =>
  isId(value) ? parseId(value).name : String(value);

function since(at: string, now: Date): string {
  const minutes = Math.max(
    0,
    Math.round((now.getTime() - Date.parse(at)) / 60_000),
  );
  if (minutes < 120) return `${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} hours` : `${Math.round(hours / 24)} days`;
}
const age = (snapshot: Snapshot, now: Date): string =>
  `${since(snapshot.at, now)} old`;

const count = (many: number, one: string, more = `${one}s`): string =>
  `${many} ${many === 1 ? one : more}`;

// "bus / bus-drain lag": a check's section and what it asks.
function checkName(check: Id): string {
  const { name } = parseId(check);
  const slash = name.indexOf("/");
  return `${name.slice(0, slash)} / ${name.slice(slash + 1)}`;
}

function redText(host: string, rows: RedGroup[]): string {
  if (rows.length === 0) return "";
  const checks = rows.reduce((sum, row) => sum + row.checks.length, 0);
  const groups = rows.map((row) => {
    const heading =
      row.shared === null
        ? `${row.section ?? "a section"}, a doctor section; orrery matched no unit by name`
        : row.sharedStatus === null
          ? `${bare(row.shared)}, which no check is about`
          : `${bare(row.shared)}, whose own checks say ${row.sharedStatus}`;
    const width = Math.max(
      ...row.checks.map((check) => checkName(check.check).length),
    );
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
const SEVERITY: readonly string[] = [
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
const bySeverity = (a: Change, b: Change): number =>
  SEVERITY.indexOf(a.effect) - SEVERITY.indexOf(b.effect)
  || (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0);

function diffText(rows: Change[]): string {
  const hosts = new Map<string, Change[]>();
  for (const row of rows) {
    const host = parseId(row.unit).host ?? "";
    hosts.set(host, [...(hosts.get(host) ?? []), row]);
  }
  return [...hosts]
    .map(([host, changes]) => {
      const own = changes.filter((row) => row.through === null).length;
      const carried = changes.length - own;
      const more =
        carried === 0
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
        if (row.through === null) return [bare(row.unit), row.effect];
        const after =
          row.effect === "restarts with it"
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

const HOST_ANSWERS: Record<
  HostQuery,
  (v: View, host: string) => { answer: Answer<unknown>; text: string }
> = {
  "why-red": (v, host) => {
    const answer = whyRed(v, host);
    return { answer, text: redText(host, answer.rows) };
  },
  dark: (v, host) => {
    const answer = dark(v, host);
    const text =
      answer.notes.length > 0
        ? ""
        : answer.rows.length === 0
          ? `every unit on ${host} has a check about it or a note.\n`
          : `${count(answer.rows.length, "unit")} on ${host} that no check is about and no note mentions:\n${answer.rows.map((row) => `  ${bare(row.unit)}\n`).join("")}`;
    return { answer, text };
  },
};

function table(rows: string[][]): string {
  const widths = rows[0]!.map((_, column) =>
    Math.max(...rows.map((row) => row[column]!.length)),
  );
  return rows
    .map(
      (row) =>
        `  ${row.map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column]!))).join("  ")}\n`,
    )
    .join("");
}

const ANSWERS: Record<
  Query,
  (v: View, id: Id) => { answer: Answer<unknown>; text: string }
> = {
  stops: (v, id) => {
    const answer = stops(v, id);
    const text =
      answer.rows.length === 0
        ? `nothing requires, binds to or is part of ${named(id)}.\n`
        : `stopping ${named(id)} also stops:\n${table(answer.rows.map((row) => [bare(row.unit), row.via, bare(row.through)]))}`;
    return { answer, text };
  },
  needs: (v, id) => {
    const answer = needs(v, id);
    const text =
      answer.rows.length === 0
        ? `${named(id)} requires nothing.\n`
        : `${named(id)} stops if any of these stop:\n${table(answer.rows.map((row) => [bare(row.unit), "because", bare(row.through), row.via, "it"]))}`;
    return { answer, text };
  },
  where: (v, id) => {
    const answer = where(v, id);
    const text =
      answer.rows.length === 0
        ? ""
        : `${named(id)} is declared in:\n${answer.rows
            .map((row) => {
              const others =
                row.alsoDeclares.length === 0
                  ? ""
                  : `    also declares: ${row.alsoDeclares.map(bare).join(", ")}\n`;
              return `  ${bare(row.module)}\n${others}`;
            })
            .join("")}`;
    return { answer, text };
  },
  show: (v, id) => {
    const answer = show(v, id);
    const text =
      answer.rows.length === 0
        ? ""
        : `${named(id)}\n${table(
            answer.rows.map((row) => [
              row.direction === "in" ? `<- ${row.predicate}` : row.predicate,
              bare(row.object),
              `(${row.source})`,
            ]),
          )}`;
    return { answer, text };
  },
};

function sourced(fact: Fact): string {
  const source = fact.source;
  const where =
    source.kind === "declared" || source.kind === "inferred"
      ? `${source.kind} at ${source.rev.slice(0, 7)}`
      : `${source.kind} by ${source.by}`;
  return `  ${fact.subject}  ${fact.predicate}  ${String(fact.object)}  (${where})\n`;
}

export async function run(world: World): Promise<number> {
  try {
    return await answer(world);
  } catch (error) {
    // The one failure that is the asker's to fix, said as a usage error.
    if (!(error instanceof AmbiguousRevision)) throw error;
    world.err(`${error.message}\n`);
    return 2;
  }
}

// Nobody named a flake, and there is none here to fall back to.
const nowhere = async (world: World, choice: Choice): Promise<boolean> =>
  choice.by === "directory"
  && (await world.read(resolvePath(choice.ref, "flake.nix"))) === null;

// Only a question health can answer waits on a network: what is declared is
// answered from the snapshot alone.
function liveFor(args: Args): Parameters<typeof loadLayers>[3] {
  if (args.command === "why-red" || args.command === "dark")
    return { host: args.subject.replace(/^host:/, "") };
  return args.command === "show" || args.command === "export"
    ? "every"
    : "none";
}

async function answerFlake(
  world: World,
  choice: Choice,
  json: boolean,
): Promise<number> {
  const snapshot = await world.load(choice.ref);
  if (snapshot === null && (await nowhere(world, choice))) {
    world.err(noFlake(choice));
    return 1;
  }
  if (json) {
    const newest =
      snapshot === null
        ? null
        : { rev: snapshot.rev, dirty: snapshot.dirty, at: snapshot.at };
    world.out(
      `${JSON.stringify({ query: "flake", flake: flakeName(choice), chosenBy: choice.by, snapshot: newest }, null, 2)}\n`,
    );
    return 0;
  }
  world.out(
    table([
      ["flake", flakeName(choice)],
      ["chosen by", CHOSEN_BY[choice.by]],
      [
        "snapshot",
        snapshot === null
          ? `none yet; take one with: orrery2 snapshot ${cleanFlakeRef(choice.ref)}`
          : `${shortRev(snapshot)}${snapshot.dirty ? " of an uncommitted tree" : ""}, ${age(snapshot, world.now())}`,
      ],
    ]),
  );
  return 0;
}

async function answer(world: World): Promise<number> {
  if (world.argv[0] === "doctor") {
    const choice = chooseFlake(world.argv[1], world.env);
    if (choice.by !== "named")
      world.out(
        `ok    flake: ${flakeName(choice)}, chosen by ${CHOSEN_BY[choice.by]}\n`,
      );
    const code = await doctor(choice.ref, undefined, (line) => {
      world.out(`${line}\n`);
    });
    // Last, because the declared map never depends on an observer.
    const lines = await observerLines(
      world,
      { health: [], healthUrl: undefined, notes: undefined },
      world.now(),
    );
    for (const line of lines) world.out(`${line}\n`);
    return lines.some((line) => line.startsWith("fail")) ? 1 : code;
  }
  const parsed = parseArgs(world.argv);
  if (typeof parsed === "string") {
    world.err(parsed === "usage" ? `${USAGE}\n` : `${parsed}\n\n${USAGE}\n`);
    return 2;
  }
  const choice = chooseFlake(parsed.flake, world.env);
  const args = { ...parsed, flake: choice.ref };
  const flake = cleanFlakeRef(args.flake);

  if (args.command === "flake") return answerFlake(world, choice, args.json);

  if (args.command === "snapshot") {
    const snapshot = await world.extract(args.flake);
    const path = await world.save(args.flake, snapshot);
    const things = new Set(snapshot.facts.map((fact) => fact.subject)).size;
    world.out(
      `snapshot ${shortRev(snapshot)}: ${snapshot.facts.length} facts about ${things} things, in ${path}\n`,
    );
    return 0;
  }

  // A note is written to a file the person named. Refused before anything
  // is read, so a missing flag never costs an evaluation.
  const notes = notesPath(world, args);
  if (args.command === "note" && notes === undefined) {
    world.err(
      "note needs --notes <file> or ORRERY_NOTES; orrery has no default place to write\n",
    );
    return 2;
  }

  let snapshot = args.fresh ? null : await world.load(args.flake, args.rev);
  if (snapshot === null && args.fresh) {
    snapshot = await world.extract(args.flake);
    await world.save(args.flake, snapshot);
  }
  if (snapshot === null) {
    world.err(
      (await nowhere(world, choice))
        ? noFlake(choice)
        : args.rev === undefined
          ? noSnapshot(choice)
          : `no snapshot of ${flake} at ${args.rev}. Check that revision out and run: orrery2 snapshot ${flake}\n`,
    );
    return 1;
  }

  if (args.command === "hosts") {
    const v = view(snapshot.facts);
    const said = (id: Id, predicate: string): string[] =>
      (v.about.get(id) ?? []).filter((fact) => fact.predicate === predicate)
                             .map((fact) => String(fact.object));
    const rows = [...v.about.keys()]
      .filter((id) => said(id, "is").includes("host"))
      .sort()
      .map((id) => {
        const units = (v.pointingAt.get(id) ?? []).filter(
          (fact) =>
            fact.predicate === "on"
            && parseId(fact.subject).kind === "unit"
            && defined(v, fact.subject),
        ).length;
        return [
          parseId(id).name,
          said(id, "platform")[0] ?? "unknown",
          count(units, "unit"),
          said(id, "skipped")
            .map((gap) => `incomplete: ${gap}`)
            .join("; "),
        ];
      });
    if (args.json)
      world.out(`${JSON.stringify({ query: "hosts", rows }, null, 2)}\n`);
    else world.out(table(rows));
    world.out(
      `snapshot ${shortRev(snapshot)}${snapshot.dirty ? " of an uncommitted tree" : ""}, ${age(snapshot, world.now())}\n`,
    );
    return 0;
  }

  if (args.command === "diff") {
    const from = await world.load(args.flake, args.subject);
    if (from === null) {
      world.err(
        `no snapshot of ${flake} at ${printable(args.subject)}. Check that revision out and run: orrery2 snapshot ${flake}\n`,
      );
      return 1;
    }
    if (args.host !== undefined) {
      const hosts = [
        ...new Set(
          [...from.facts, ...snapshot.facts]
            .filter((fact) => fact.predicate === "is" && fact.object === "host")
            .map((fact) => parseId(fact.subject).name),
        ),
      ].sort();
      if (!hosts.includes(args.host)) {
        world.err(
          `no host named ${printable(args.host)} in either snapshot. Hosts: ${hosts.join(", ")}\n`,
        );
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
      : compare(view(from.facts), view(snapshot.facts), args.host);
    if (args.json) {
      world.out(
        `${JSON.stringify({ query: "diff", ...answer, from: { rev: from.rev, dirty: from.dirty, at: from.at }, snapshot: { rev: snapshot.rev, dirty: snapshot.dirty, at: snapshot.at } }, null, 2)}\n`,
      );
      return 0;
    }
    // First, so the direction cannot be missed: "newest" is the snapshot
    // taken last, which is not always the later commit.
    if (!same)
      world.out(
        `switching from ${shortRev(from)} to ${shortRev(snapshot)}\n\n`,
      );
    const text = diffText(answer.rows);
    world.out(text === "" ? "" : `${text}\n`);
    for (const note of answer.notes) world.out(`${printable(note)}\n`);
    if (args.because)
      world.out(`because:\n${answer.because.map(sourced).join("")}`);
    world.out(
      `snapshots: ${shortRev(from)} taken ${since(from.at, world.now())} ago, ${shortRev(snapshot)} taken ${since(snapshot.at, world.now())} ago\n`,
    );
    return 0;
  }

  const layered = await loadLayers(world, args, snapshot, liveFor(args));
  const facts = [...snapshot.facts, ...layered.facts];
  const footer = (host: string | null): void => {
    world.out(
      `snapshot ${shortRev(snapshot!)}${snapshot!.dirty ? " of an uncommitted tree" : ""}, ${age(snapshot!, world.now())}\n`,
    );
    for (const layer of layered.layers) {
      if (layer.kind !== "health" || (host !== null && layer.host !== host))
        continue;
      world.out(
        `doctor on ${layer.host}, seen ${since(layer.at, world.now())} ago${layer.complete ? "" : ", in a run that did not finish"}${layer.unread === 0 ? "" : `, with ${count(layer.unread, "row")} it could not read`}\n`,
      );
    }
  };
  const stamp = {
    snapshot: { rev: snapshot.rev, dirty: snapshot.dirty, at: snapshot.at },
    layers: layered.layers,
  };

  if (args.command === "export") {
    // One file for the map to read. It holds what a snapshot holds, so it is
    // as secrets-adjacent as one and belongs nowhere that is committed.
    const path = `${args.out!.replace(/\/+$/, "")}/snapshot.json`;
    // For the map's deploy lens: what switching from that revision to this
    // one would do. Read before anything is written, so a missing snapshot
    // leaves the last good file alone.
    let comparison: object | undefined;
    let compared = "";
    if (args.against !== undefined) {
      const from = await world.load(args.flake, args.against);
      if (from === null) {
        world.err(
          `no snapshot of ${flake} at ${printable(args.against)}. Check that revision out and run: orrery2 snapshot ${flake}\n`,
        );
        return 1;
      }
      const answer = compare(view(from.facts), view(snapshot.facts));
      comparison = {
        from: { rev: from.rev, dirty: from.dirty, at: from.at },
        rows: answer.rows,
        notes: answer.notes,
        compared: answer.compared,
      };
      compared = `, compared against ${shortRev(from)}: ${count(answer.rows.length, "unit")} affected`;
    }
    await world.write(
      path,
      JSON.stringify({
        ...snapshot,
        facts,
        layers: layered.layers,
        ...(comparison === undefined ? {} : { comparison }),
      }),
    );
    world.out(
      `wrote ${path}: snapshot ${shortRev(snapshot)}, ${snapshot.facts.length} facts, ${age(snapshot, world.now())}${compared}\n`,
    );
    return 0;
  }

  const v = view(facts);
  if (args.command === "why-red" || args.command === "dark") {
    const host = args.subject.replace(/^host:/, "");
    const { answer, text } = HOST_ANSWERS[args.command](v, host);
    if (args.json) {
      world.out(
        `${JSON.stringify({ query: args.command, subject: host, ...answer, ...stamp }, null, 2)}\n`,
      );
      return 0;
    }
    world.out(text);
    for (const note of answer.notes) world.out(`${printable(note)}\n`);
    if (args.because)
      world.out(`because:\n${answer.because.map(sourced).join("")}`);
    footer(host);
    return 0;
  }
  const found = resolve(v, args.subject);
  if (found.length === 0) {
    world.err(
      `nothing named ${printable(args.subject)} in snapshot ${shortRev(snapshot)}. Try 'orrery2 show <host>' to see what is there.\n`,
    );
    return 2;
  }
  if (found.length > 1) {
    const candidates = found.map((id) => {
      const { host, name } = parseId(id);
      return host === null ? name : `${host}/${name}`;
    });
    world.err(
      `${printable(args.subject)} names ${found.length} things: ${candidates.join(", ")}. Say which, as host/name.\n`,
    );
    return 2;
  }

  const subject = found[0]!;
  if (args.command === "note") {
    // A hand-edited file may end without a newline, and a line glued to
    // the last one would lose both notes.
    const held = (await world.read(notes!))?.text ?? "";
    const line = noteLine(
      subject,
      args.text,
      world.user(),
      world.now().toISOString(),
    );
    await world.append(
      notes!,
      held === "" || held.endsWith("\n") ? line : `\n${line}`,
    );
    world.out(`noted on ${named(subject)}, in ${notes!}\n`);
    return 0;
  }
  const { answer, text } = ANSWERS[args.command](v, subject);
  if (args.json) {
    world.out(
      `${JSON.stringify({ query: args.command, subject, ...answer, ...stamp }, null, 2)}\n`,
    );
    return 0;
  }
  world.out(text);
  for (const note of answer.notes) world.out(`${note}\n`);
  if (args.because)
    world.out(`because:\n${answer.because.map(sourced).join("")}`);
  footer(parseId(subject).host ?? parseId(subject).name);
  return 0;
}

const GET_SECONDS = 5;

// The code says what went wrong in a word. The message under it can be a
// TLS library's internals.
export function connectionFault(error: unknown): string {
  if (error instanceof Error && error.name === "TimeoutError")
    return `no answer in ${GET_SECONDS} seconds`;
  const cause = (error as { cause?: { code?: string; message?: string } })
    .cause;
  if (cause?.message === "unexpected redirect")
    return "it redirects elsewhere, and orrery asks only the address given";
  return cause?.code === undefined
    ? "could not connect"
    : `could not connect (${cause.code})`;
}

// One address, asked once. A redirect is refused, so what was configured is
// the only place this ever talks to.
async function getText(url: string): Promise<string> {
  let response: Response;
  let body: string;
  try {
    response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(GET_SECONDS * 1000),
    });
    body = await response.text();
  } catch (error) {
    throw new Error(connectionFault(error));
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return body;
}

export const SYSTEM: Omit<World, "argv"> = {
  out: (text) => {
    process.stdout.write(text);
  },
  err: (text) => {
    process.stderr.write(text);
  },
  now: () => new Date(),
  extract: (flake) => extract(flake),
  load: (flake, rev) =>
    loadSnapshot(stateDir(process.env, flake), rev, (line) => {
      process.stderr.write(`skipped: ${line}\n`);
    }),
  save: (flake, snapshot) =>
    saveSnapshot(stateDir(process.env, flake), snapshot),
  write: async (path, text) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text, { mode: 0o600 });
  },
  env: process.env,
  read: async (path) => {
    try {
      const [text, { mtime }] = await Promise.all([
        readFile(path, "utf8"),
        stat(path),
      ]);
      return { text, modified: mtime };
    } catch {
      return null;
    }
  },
  append: (path, text) => appendFile(path, text),
  get: getText,
  user: () => userInfo().username,
};

if (require.main === module) {
  quietOnClosedPipe(process.stdout, (code) => process.exit(code));
  run({ ...SYSTEM, argv: process.argv.slice(2) }).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(
        `orrery2 failed: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      process.exitCode = 1;
    },
  );
}
