import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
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
export function stateDir(
  env: Record<string, string | undefined>,
  flakeRef: string,
): string {
  const base = env.XDG_STATE_HOME ?? join(env.HOME ?? ".", ".local", "state");
  const key = createHash("sha256").update(resolve(flakeRef))
                                  .digest("hex")
                                  .slice(0, 16);
  return join(base, "orrery", key);
}

const fileOf = (dir: string, rev: string): string => join(dir, `${rev}.jsonl`);

// One header line, then one line per fact: a snapshot diffs and greps as text.
export async function saveSnapshot(
  dir: string,
  snapshot: Snapshot,
): Promise<string> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const { facts, ...rest } = snapshot;
  const header: Header = { orrery: 1, ...rest, facts: facts.length };
  const path = fileOf(dir, snapshot.rev);
  await writeFile(
    path,
    [header, ...facts].map((line) => JSON.stringify(line)).join("\n") + "\n",
    { mode: 0o600 },
  );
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
  if (header.orrery !== 1 || typeof header.rev !== "string")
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
  return {
    rev: header.rev,
    dirty: header.dirty,
    flake: header.flake,
    at: header.at,
    facts,
  };
}

// The named revision, or the newest snapshot when none is named.
export async function loadSnapshot(
  dir: string,
  rev?: string,
): Promise<Snapshot | null> {
  let names: string[];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith(".jsonl"));
  } catch {
    return null;
  }
  if (rev !== undefined)
    return names.includes(`${rev}.jsonl`) ? read(fileOf(dir, rev)) : null;
  const all = await Promise.all(names.map((name) => read(join(dir, name))));
  return all.sort((a, b) => (a.at < b.at ? 1 : -1))[0] ?? null;
}
