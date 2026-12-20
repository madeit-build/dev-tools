import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { checkFact, type Fact } from "../facts";
import type { Snapshot } from "../extract/extract";

interface Header {
  orrery: 1;
  rev: string;
  dirty: boolean;
  flake: string;
  at: string;
  facts: number;
}

// Which flake this is, whatever revision or branch of it was asked for:
// snapshots of one flake sit side by side so one can be compared to another.
// A path is resolved, since "." means a different flake in each directory. A
// URL is not, and loses the two parameters that pick a moment in it.
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// Nix takes a flake named by its flake.nix as the directory holding it, so
// both names are one flake here too.
function local(...parts: string[]): string {
  const path = resolve(...parts);
  return basename(path) === "flake.nix" ? dirname(path) : path;
}
function identity(flakeRef: string): string {
  const [whole = ""] = flakeRef.split("#");
  if (!SCHEME.test(whole)) return local(whole);
  const [base = "", query = ""] = whole.split("?");
  const pairs = query.split("&").filter((pair) => pair !== "");
  // A flake on this machine is one flake whether it is named by path, by
  // `path:`, or as a directory of a local git repository.
  if (base.startsWith("path:")) return local(base.slice("path:".length));
  if (base.startsWith("git+file://")) {
    const dir =
      pairs.find((pair) => pair.startsWith("dir="))?.slice("dir=".length) ?? "";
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
export function stateDir(
  env: Record<string, string | undefined>,
  flakeRef: string,
): string {
  const base =
    env.XDG_STATE_HOME || (env.HOME ? join(env.HOME, ".local", "state") : "");
  if (base === "")
    throw new Error(
      "orrery keeps snapshots under HOME or XDG_STATE_HOME, and neither is set",
    );
  if (!isAbsolute(base))
    throw new Error(
      `orrery keeps snapshots under an absolute path, and the state directory is ${base}`,
    );
  const key = createHash("sha256").update(identity(flakeRef))
                                  .digest("hex")
                                  .slice(0, 16);
  return join(base, "orrery", key);
}

const fileOf = (dir: string, rev: string): string => join(dir, `${rev}.jsonl`);

// One header line, then one line per fact: a snapshot diffs and greps as
// text. Written beside its final name and moved into place, so a run that is
// interrupted leaves the last good snapshot and no half of a new one.
export async function saveSnapshot(
  dir: string,
  snapshot: Snapshot,
): Promise<string> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const { facts, ...rest } = snapshot;
  const header: Header = { orrery: 1, ...rest, facts: facts.length };
  const path = fileOf(dir, snapshot.rev);
  const partial = `${path}.${process.pid}.partial`;
  await writeFile(
    partial,
    [header, ...facts].map((line) => JSON.stringify(line)).join("\n") + "\n",
    { mode: 0o600 },
  );
  await rename(partial, path);
  return path;
}

async function read(path: string): Promise<Snapshot> {
  const [first, ...rest] = (await readFile(path, "utf8")).trimEnd().split("\n");
  const refuse = (line: number, why: string): never => {
    throw new Error(
      `${path} is not a snapshot orrery can read: line ${line}: ${why}. Take a new one with 'orrery2 snapshot <flake>'.`,
    );
  };
  let header: Header;
  try {
    header = JSON.parse(first ?? "") as Header;
  } catch {
    return refuse(1, "not JSON");
  }
  if (header === null || header.orrery !== 1 || typeof header.rev !== "string")
    refuse(1, "no orrery header");
  const facts = rest.map((line, at) => {
    let fact: Fact;
    try {
      fact = JSON.parse(line) as Fact;
    } catch {
      return refuse(at + 2, "not JSON");
    }
    const problem = checkFact(fact);
    return problem === null ? fact : refuse(at + 2, problem);
  });
  // A file cut short still parses line by line. The header says how many
  // facts were written, so a truncated snapshot is refused and not believed.
  if (facts.length !== header.facts)
    refuse(
      1,
      `it holds ${facts.length} facts and its header says ${header.facts}`,
    );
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
export class AmbiguousRevision extends Error {
  constructor(
    readonly asked: string,
    readonly candidates: string[],
  ) {
    super(
      `${asked} begins ${candidates.length} snapshots: ${candidates
        .map((rev) => rev.slice(0, Math.max(12, asked.length + 4)))
        .join(", ")}. Give more of it.`,
    );
    this.name = "AmbiguousRevision";
  }
}

export async function loadSnapshot(
  dir: string,
  rev?: string,
  warn: (line: string) => void = () => {},
): Promise<Snapshot | null> {
  let names: string[];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith(".jsonl"));
  } catch {
    return null;
  }
  if (rev !== undefined) {
    if (names.includes(`${rev}.jsonl`)) return read(fileOf(dir, rev));
    // People name a revision by how it starts. Four characters is git's own
    // floor for an abbreviation.
    const begun =
      rev.length < 4 ? [] : names.filter((name) => name.startsWith(rev));
    if (begun.length > 1)
      throw new AmbiguousRevision(
        rev,
        begun.map((name) => name.slice(0, -".jsonl".length)).sort(),
      );
    return begun.length === 1 ? read(join(dir, begun[0]!)) : null;
  }
  const readable: Snapshot[] = [];
  for (const name of names) {
    try {
      readable.push(await read(join(dir, name)));
    } catch (error) {
      warn(error instanceof Error ? error.message : String(error));
    }
  }
  return readable.sort((a, b) => (a.at < b.at ? 1 : -1))[0] ?? null;
}
