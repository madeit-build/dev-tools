import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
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
  const key = createHash("sha256").update(resolve(flakeRef))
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
  if (rev !== undefined)
    return names.includes(`${rev}.jsonl`) ? read(fileOf(dir, rev)) : null;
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
