import { useEffect, useState } from "react";
import type { Fact } from "@orrery/facts";

export interface Snapshot {
  rev: string;
  dirty: boolean;
  flake: string;
  at: string;
  facts: Fact[];
}

export type Loaded =
  | { state: "loading" }
  | { state: "missing" }
  | { state: "unreadable"; why: string }
  | { state: "ready"; snapshot: Snapshot };

// One file, written by `orrery2 export`. A missing one is the day-one state
// and says what to run; it is not an error to hide behind a blank page.
export function useSnapshot(url: string): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  useEffect(() => {
    let current = true;
    fetch(url)
      .then(async (response) => {
        if (!response.ok) return { state: "missing" } as const;
        // A dev server answers a missing file with its own index page.
        const text = await response.text();
        if (text.trimStart().startsWith("<"))
          return { state: "missing" } as const;
        const parsed = JSON.parse(text) as Snapshot;
        if (!Array.isArray(parsed.facts) || typeof parsed.rev !== "string") {
          return {
            state: "unreadable",
            why: "it has no facts or no revision",
          } as const;
        }
        return { state: "ready", snapshot: parsed } as const;
      })
      .catch(
        (error: unknown) =>
          ({
            state: "unreadable",
            why: error instanceof Error ? error.message : String(error),
          }) as const,
      )
      .then((next) => {
        if (current) setLoaded(next);
      });
    return () => {
      current = false;
    };
  }, [url]);
  return loaded;
}
