import { parseId, type Id } from "@orrery/facts";
import {
  needs,
  resolve,
  show,
  stops,
  where,
  type Answer,
  type View,
} from "@orrery/query";

const QUERIES = { stops, needs, where, show } as const;
export type Query = keyof typeof QUERIES;

export type Asked =
  | { ok: true; query: Query; subject: Id; answer: Answer<unknown> }
  | { ok: false; message: string };

// The command line, in the app: the same words, the same queries, the same
// answers. A bare name is a question about that thing.
export function ask(v: View, text: string): Asked {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0)
    return {
      ok: false,
      message: "ask: stops, needs, where or show, then a unit as host/name",
    };
  const named = words.length > 1 && words[0]! in QUERIES;
  const query = (named ? words[0] : "show") as Query;
  const typed = (named ? words.slice(1) : words).join(" ");

  const found = resolve(v, typed);
  if (found.length === 0)
    return { ok: false, message: `nothing named ${typed} in this snapshot` };
  if (found.length > 1) {
    const candidates = found.map((id) => {
      const { host, name } = parseId(id);
      return host === null ? name : `${host}/${name}`;
    });
    return {
      ok: false,
      message: `${typed} names ${found.length} things: ${candidates.join(", ")}. Say which, as host/name.`,
    };
  }
  return {
    ok: true,
    query,
    subject: found[0]!,
    answer: QUERIES[query](v, found[0]!),
  };
}

const CARRIES = new Set(["requires", "requisite", "binds-to", "part-of"]);

// A question worth asking of whatever fleet is loaded: what stops with the
// unit the most others cannot run without.
export function example(v: View): string {
  let best: { id: Id; leaning: number } | null = null;
  for (const id of [...v.about.keys()].sort()) {
    if (parseId(id).kind !== "unit") continue;
    if (!(v.about.get(id) ?? []).some((fact) => fact.predicate === "is"))
      continue;
    const leaning = (v.pointingAt.get(id) ?? []).filter((fact) =>
      CARRIES.has(fact.predicate),
    ).length;
    if (best === null || leaning > best.leaning) best = { id, leaning };
  }
  if (best === null) return "stops <host>/<unit>";
  const { host, name } = parseId(best.id);
  return `stops ${host}/${name.replace(/\.service$/, "")}`;
}
