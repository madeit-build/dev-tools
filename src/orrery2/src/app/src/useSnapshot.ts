import { useEffect, useState } from "react";
import { checkFact, type Fact } from "@orrery/facts";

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

export interface Snapshot {
  rev: string;
  dirty: boolean;
  flake: string;
  at: string;
  facts: Fact[];
  layers: Layer[];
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
    snapshot: { ...(parsed as Snapshot), layers: layersOf(parsed.layers) },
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
