import { useEffect, useState } from "react";
import { checkFact, isId, type Fact } from "@orrery/facts";
import { EFFECTS, type Change } from "@orrery/query";

// What was laid over the declared facts when the file was written, and how
// old each is.
export type Layer =
  | {
      kind: "health";
      host: string;
      at: string;
      complete: boolean;
      unread: number;
    }
  | { kind: "notes"; count: number };

// Only what is exactly a layer. Their text is printed in the header.
function layersOf(given: unknown): Layer[] {
  if (!Array.isArray(given)) return [];
  return given.flatMap((layer: unknown): Layer[] => {
    if (layer === null || typeof layer !== "object") return [];
    const { kind, host, at, complete, count, unread } = layer as Record<
      string,
      unknown
    >;
    if (kind === "notes" && typeof count === "number") return [{ kind, count }];
    if (
      kind !== "health"
      || typeof host !== "string"
      || typeof at !== "string"
      || Number.isNaN(Date.parse(at))
    )
      return [];
    return [
      {
        kind,
        host,
        at,
        complete: complete === true,
        unread: typeof unread === "number" && unread > 0 ? unread : 0,
      },
    ];
  });
}

// What switching from another revision to this one would do, as `orrery2
// export --against` wrote it.
export interface Comparison {
  from: { rev: string; at: string };
  rows: Change[];
  notes: string[];
  // The hosts it looked at. One left out was not found unchanged.
  compared: string[];
}

const idOrNull = (value: unknown): boolean => value === null || isId(value);

// All of it or none: a comparison with one row we cannot trust is not one
// to draw a deploy from.
function comparisonOf(given: unknown): Comparison | null {
  if (given === null || typeof given !== "object") return null;
  const { from, rows, notes, compared } = given as Record<string, unknown>;
  if (
    from === null
    || typeof from !== "object"
    || !Array.isArray(rows)
    || !Array.isArray(notes)
    || !Array.isArray(compared)
    || !compared.every((host) => typeof host === "string")
  )
    return null;
  const { rev, at } = from as Record<string, unknown>;
  if (
    typeof rev !== "string"
    || typeof at !== "string"
    || Number.isNaN(Date.parse(at))
  )
    return null;
  const sound = rows.every((row: unknown) => {
    if (row === null || typeof row !== "object") return false;
    const { unit, changed, effect, via, through, comesBack } = row as Record<
      string,
      unknown
    >;
    return (
      isId(unit)
      && typeof changed === "boolean"
      && (EFFECTS as readonly unknown[]).includes(effect)
      && (via === null || typeof via === "string")
      && idOrNull(through)
      && (comesBack === null || typeof comesBack === "boolean")
    );
  });
  if (!sound || !notes.every((note) => typeof note === "string")) return null;
  return {
    from: { rev, at },
    rows: rows as Change[],
    notes: notes as string[],
    compared: compared as string[],
  };
}

export interface Snapshot {
  rev: string;
  dirty: boolean;
  flake: string;
  at: string;
  facts: Fact[];
  layers: Layer[];
  comparison: Comparison | null;
  // Set when the file holds a comparison that did not pass. That is not the
  // same as holding none, and the page says which.
  comparisonProblem: string | null;
}

export type Loaded =
  | { state: "loading" }
  | { state: "missing" }
  | { state: "unreadable"; why: string }
  | { state: "ready"; snapshot: Snapshot };

// What was fetched, as a snapshot or as the reason it is not one. The file is
// somebody else's to have cut short or edited, so every fact is held to the
// vocabulary here, once, and nothing downstream has to defend against it.
export function readSnapshot(text: string): Loaded {
  // A dev server answers a missing file with its own index page.
  if (text.trimStart().startsWith("<")) return { state: "missing" };
  const unreadable = (why: string): Loaded => ({ state: "unreadable", why });
  let parsed: Partial<Snapshot> | null;
  try {
    parsed = JSON.parse(text) as Partial<Snapshot> | null;
  } catch {
    return unreadable("it is not JSON");
  }
  if (parsed === null || typeof parsed !== "object")
    return unreadable("it is not a snapshot");
  if (typeof parsed.rev !== "string") return unreadable("it has no revision");
  if (typeof parsed.at !== "string" || Number.isNaN(Date.parse(parsed.at)))
    return unreadable("it does not say when it was taken");
  if (!Array.isArray(parsed.facts)) return unreadable("it has no facts");
  for (const [at, fact] of parsed.facts.entries()) {
    if (
      fact === null
      || typeof fact !== "object"
      || typeof fact.source !== "object"
      || fact.source === null
    ) {
      return unreadable(`fact ${at + 1} is not a fact`);
    }
    const problem = checkFact(fact);
    if (problem !== null) return unreadable(`fact ${at + 1}: ${problem}`);
  }
  return {
    state: "ready",
    snapshot: {
      ...(parsed as Snapshot),
      layers: layersOf(parsed.layers),
      comparison: comparisonOf(parsed.comparison),
      comparisonProblem:
        parsed.comparison != null && comparisonOf(parsed.comparison) === null
          ? "this file holds a comparison that could not be read; export it again with --against <rev>"
          : null,
    },
  };
}

// One file, written by `orrery2 export`. A missing one is the day-one state
// and says what to run; it is not an error to hide behind a blank page.
export function useSnapshot(url: string): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  useEffect(() => {
    let current = true;
    fetch(url)
      .then(async (response): Promise<Loaded> =>
        response.ok
          ? readSnapshot(await response.text())
          : { state: "missing" },
      )
      .catch((error: unknown): Loaded => ({
        state: "unreadable",
        why: error instanceof Error ? error.message : String(error),
      }))
      .then((next) => {
        if (current) setLoaded(next);
      });
    return () => {
      current = false;
    };
  }, [url]);
  return loaded;
}
