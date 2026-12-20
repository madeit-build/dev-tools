import { hostId, printable, type Fact } from "../facts";
import type { Snapshot } from "../extract/extract";
import { inferChecks, readNotes, readSink } from "../observe";
import { defined, view } from "../query";

// What was laid over the snapshot for this answer, and how old each is. An
// observation with no age is a lie, so the age travels with the answer.
export type Layer =
  | {
      kind: "health";
      host: string;
      at: string;
      complete: boolean;
      unread: number;
    }
  | { kind: "notes"; count: number };

export interface Sources {
  health: string[];
  notes: string | undefined;
}

export interface Reader {
  env: Record<string, string | undefined>;
  err(text: string): void;
  read(path: string): Promise<{ text: string; modified: Date } | null>;
}

export const notesPath = (
  reader: Reader,
  sources: Sources,
): string | undefined =>
  sources.notes ?? (reader.env.ORRERY_NOTES || undefined);

// Where each host's sink is: the environment, then the flags, so a flag wins.
export function sinkPaths(
  reader: Reader,
  sources: Sources,
): Map<string, string> {
  const paths = new Map<string, string>();
  const fromEnv = (reader.env.ORRERY_HEALTH ?? "").split(",")
                                                  .filter((spec) => spec.trim() !== "");
  for (const spec of [...fromEnv, ...sources.health]) {
    const equals = spec.indexOf("=");
    if (equals <= 0 || equals === spec.length - 1) {
      reader.err(`skipped: --health ${printable(spec)} is not host=file\n`);
      continue;
    }
    paths.set(spec.slice(0, equals).trim(), spec.slice(equals + 1).trim());
  }
  return paths;
}

// The files a person named, as facts. Anything unreadable is said on stderr
// and left out; the declared answer never waits on an observer.
export async function loadLayers(
  reader: Reader,
  sources: Sources,
  snapshot: Snapshot,
): Promise<{ facts: Fact[]; layers: Layer[] }> {
  const declared = view(snapshot.facts);
  const facts: Fact[] = [];
  const layers: Layer[] = [];

  for (const [host, path] of sinkPaths(reader, sources)) {
    if (!defined(declared, hostId(host))) {
      reader.err(
        `skipped: health for ${printable(host)}: no host by that name in this snapshot\n`,
      );
      continue;
    }
    const file = await reader.read(path);
    if (file === null) {
      reader.err(
        `skipped: health for ${host}: cannot read ${printable(path)}\n`,
      );
      continue;
    }
    const at = file.modified.toISOString();
    const seen = readSink(file.text, host, at);
    for (const problem of seen.problems)
      reader.err(`skipped: health for ${host}, ${problem}\n`);
    facts.push(
      ...seen.facts,
      ...inferChecks(declared, seen.facts, snapshot.rev),
    );
    layers.push({
      kind: "health",
      host,
      at,
      complete: seen.complete,
      unread: seen.unread,
    });
  }

  const path = notesPath(reader, sources);
  if (path !== undefined) {
    const file = await reader.read(path);
    // No notes file yet is the day-one state, not a fault.
    const noted = readNotes(file?.text ?? "");
    for (const problem of noted.problems)
      reader.err(`skipped: notes, ${problem}\n`);
    facts.push(...noted.facts);
    if (file !== null)
      layers.push({ kind: "notes", count: noted.facts.length });
  }
  return { facts, layers };
}

function ago(at: Date, now: Date): string {
  const minutes = Math.max(
    0,
    Math.round((now.getTime() - at.getTime()) / 60_000),
  );
  if (minutes < 120) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48
    ? `${hours} hours ago`
    : `${Math.round(hours / 24)} days ago`;
}

// Whether each observer's source can be read, and how old it is. Nothing
// configured is fine: the declared map never needs an observer.
export async function observerLines(
  reader: Reader,
  sources: Sources,
  now: Date,
): Promise<string[]> {
  const lines: string[] = [];
  const sinks = sinkPaths(reader, sources);
  if (sinks.size === 0)
    lines.push(
      "ok    health: no sink configured (--health host=file or ORRERY_HEALTH)",
    );
  for (const [host, path] of sinks) {
    const file = await reader.read(path);
    if (file === null) {
      lines.push(
        `fail  health for ${host}: cannot read ${path}. Point it at a file 'box-doctor --sink <file>' wrote`,
      );
      continue;
    }
    const seen = readSink(file.text, host, file.modified.toISOString());
    const checks = seen.facts.filter(
      (fact) => fact.predicate === "health",
    ).length;
    const finished = seen.complete;
    const unread =
      seen.problems.length === 0
        ? ""
        : `, ${seen.problems.length} lines it could not read`;
    lines.push(
      `${finished && unread === "" ? "ok  " : "warn"}  health for ${host}: ${checks} checks${unread}, seen ${ago(file.modified, now)}${finished ? "" : ", in a run that did not finish"}`,
    );
  }

  const path = notesPath(reader, sources);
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
  const noted = readNotes(file.text);
  return [
    ...lines,
    noted.problems.length === 0
      ? `ok    notes: ${noted.facts.length} notes, in ${path}`
      : `warn  notes: ${noted.facts.length} notes, ${noted.problems.length} lines that are not notes, in ${path}`,
  ];
}
