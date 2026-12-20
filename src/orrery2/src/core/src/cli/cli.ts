import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  cleanFlakeRef,
  isId,
  parseId,
  printable,
  type Fact,
  type Id,
} from "../facts";
import { extract, type Snapshot } from "../extract/extract";
import {
  needs,
  resolve,
  show,
  stops,
  view,
  where,
  type Answer,
  type View,
} from "../query";
import { loadSnapshot, saveSnapshot, stateDir } from "../store/store";
import { doctor } from "./doctor";
import { quietOnClosedPipe } from "./pipe";

const QUERIES = ["stops", "needs", "where", "show"] as const;
type Query = (typeof QUERIES)[number];
type Command = Query | "snapshot" | "export";

export interface Args {
  command: Command;
  subject: string;
  flake: string;
  rev: string | undefined;
  out: string | undefined;
  json: boolean;
  because: boolean;
  fresh: boolean;
}

const USAGE = `usage: orrery2 snapshot <flake>
       orrery2 export <flake> --out <directory>
       orrery2 doctor <flake>
       orrery2 stops|needs|where|show <thing> [--flake <ref>] [--rev <rev>] [--fresh] [--because] [--json]

  stops   what goes down with a unit, through requires, binds-to and part-of
  needs   what a unit goes down with: the units it requires, is bound to or is part of
  where   the module that declares a thing
  show    every fact about a thing

  <thing> is a unit as host/name (".service" may be left off), or a host.`;

const VALUED = ["flake", "rev", "out"] as const;
const SWITCHES = ["json", "because", "fresh"] as const;

// The parsed command line, or what is wrong with it.
export function parseArgs(argv: string[]): Args | string {
  const args: Args = {
    command: "snapshot",
    subject: "",
    flake: ".",
    rev: undefined,
    out: undefined,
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
      return (VALUED as readonly string[]).includes(flag.slice(2))
        ? `unknown flag ${flag}; give its value as the next word`
        : `unknown flag ${flag}`;
    }
    const name = word.slice(2);
    if ((SWITCHES as readonly string[]).includes(name))
      args[name as (typeof SWITCHES)[number]] = true;
    else if ((VALUED as readonly string[]).includes(name)) {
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
  if (extra.length > 0)
    return `${printable(command)} takes one thing to ask about, and got ${extra.length + 1}`;
  if (command === "snapshot")
    return { ...args, command, flake: subject ?? args.flake };
  if (command === "export") {
    if (args.out === undefined) return "export needs --out <directory>";
    return { ...args, command, flake: subject ?? args.flake };
  }
  if (!(QUERIES as readonly string[]).includes(command))
    return `unknown command ${printable(command)}`;
  if (subject === undefined) return `${command} needs something to ask about`;
  return { ...args, command: command as Query, subject };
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

function age(snapshot: Snapshot, now: Date): string {
  const minutes = Math.max(
    0,
    Math.round((now.getTime() - Date.parse(snapshot.at)) / 60_000),
  );
  if (minutes < 120) return `${minutes} minutes old`;
  const hours = Math.round(minutes / 60);
  return hours < 48
    ? `${hours} hours old`
    : `${Math.round(hours / 24)} days old`;
}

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
  if (world.argv[0] === "doctor")
    return doctor(world.argv[1] ?? ".", undefined, (line) => {
      world.out(`${line}\n`);
    });
  const args = parseArgs(world.argv);
  if (typeof args === "string") {
    world.err(args === "usage" ? `${USAGE}\n` : `${args}\n\n${USAGE}\n`);
    return 2;
  }
  const flake = cleanFlakeRef(args.flake);

  if (args.command === "snapshot") {
    const snapshot = await world.extract(args.flake);
    const path = await world.save(args.flake, snapshot);
    const things = new Set(snapshot.facts.map((fact) => fact.subject)).size;
    world.out(
      `snapshot ${shortRev(snapshot)}: ${snapshot.facts.length} facts about ${things} things, in ${path}\n`,
    );
    return 0;
  }

  let snapshot = args.fresh ? null : await world.load(args.flake, args.rev);
  if (snapshot === null && args.fresh) {
    snapshot = await world.extract(args.flake);
    await world.save(args.flake, snapshot);
  }
  if (snapshot === null) {
    world.err(
      args.rev === undefined
        ? `no snapshot for ${flake} yet. Take one with: orrery2 snapshot ${flake}\n`
        : `no snapshot of ${flake} at ${args.rev}. Check that revision out and run: orrery2 snapshot ${flake}\n`,
    );
    return 1;
  }

  if (args.command === "export") {
    // One file for the map to read. It holds what a snapshot holds, so it is
    // as secrets-adjacent as one and belongs nowhere that is committed.
    const path = `${args.out!.replace(/\/+$/, "")}/snapshot.json`;
    await world.write(path, JSON.stringify(snapshot));
    world.out(
      `wrote ${path}: snapshot ${shortRev(snapshot)}, ${snapshot.facts.length} facts, ${age(snapshot, world.now())}\n`,
    );
    return 0;
  }

  const v = view(snapshot.facts);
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
  const { answer, text } = ANSWERS[args.command](v, subject);
  if (args.json) {
    world.out(
      `${JSON.stringify({ query: args.command, subject, ...answer, snapshot: { rev: snapshot.rev, dirty: snapshot.dirty, at: snapshot.at } }, null, 2)}\n`,
    );
    return 0;
  }
  world.out(text);
  for (const note of answer.notes) world.out(`${note}\n`);
  if (args.because)
    world.out(`because:\n${answer.because.map(sourced).join("")}`);
  world.out(
    `snapshot ${shortRev(snapshot)}${snapshot.dirty ? " of an uncommitted tree" : ""}, ${age(snapshot, world.now())}\n`,
  );
  return 0;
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
