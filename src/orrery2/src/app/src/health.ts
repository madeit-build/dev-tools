import { parseId } from "@orrery/facts";
import type { MapNode } from "@orrery/query";
import type { Layer } from "./useSnapshot";

// A unit's health as words, so status is never told by colour alone. No
// check is "unknown", which is not the same as fine.
export function healthWord(health: MapNode["health"]): string | null {
  if (health === undefined) return null;
  if (health === null) return "no check is about this";
  const checks = `${health.checks} ${health.checks === 1 ? "check" : "checks"}`;
  return `${health.status} · ${checks}${health.inferred ? ", matched by name" : ""}`;
}

export function ago(at: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  if (minutes < 120) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

// An observation with no age is a lie, so the age is said wherever health is.
export function seenAgo(
  layer: Extract<Layer, { kind: "health" }>,
  now: number = Date.now(),
): string {
  const unread =
    layer.unread === 0
      ? ""
      : `, with ${layer.unread} ${layer.unread === 1 ? "row" : "rows"} it could not read`;
  return `doctor on ${layer.host} seen ${ago(layer.at, now)}${layer.complete ? "" : ", in a run that did not finish"}${unread}`;
}

// The words on a unit. A part in the selection's story does not get to hide
// its health, or that it is undefined: colour and hatching alone would then
// be the only things saying so.
export function wordsOn(node: MapNode, tag: string | null): string {
  const health = healthWord(node.health) ?? changeWord(node.change);
  if (tag === null) return health ?? node.detail ?? node.kind;
  if (!node.defined) return `${tag}; not defined in this flake`;
  return health === null ? tag : `${tag} · ${health}`;
}

// What a switch would do to a unit, as words. Null is "the switch does not
// touch this", which under the deploy lens is worth saying.
export function changeWord(change: MapNode["change"]): string | null {
  if (change === undefined) return null;
  if (change === null) return "not touched";
  if (change.effect === "is new")
    return change.comesBack
      ? "is new, and starts"
      : "is new; nothing starts it at the switch";
  if (change.through === null) return change.effect;
  const other = parseId(change.through).name;
  if (change.effect === "restarts with it") return `restarts with ${other}`;
  return change.comesBack
    ? `stops with ${other}; still wanted, so it starts again`
    : `stops with ${other}; nothing starts it again`;
}

// A revision as a person reads it. An uncommitted tree is named by a hash of
// its contents, which means nothing to anybody.
export const revWord = (rev: string): string =>
  rev.startsWith("dirty-") ? "an uncommitted tree" : rev.slice(0, 7);

// Under the deploy lens, a comparison that did not read is said as that, and
// not as one that was never exported.
export function notesFor(
  notes: string[],
  lens: string,
  comparisonProblem: string | null,
): string[] {
  if (lens !== "deploy" || comparisonProblem === null) return notes;
  return notes.map((note) =>
    note.startsWith("no comparison is loaded") ? comparisonProblem : note,
  );
}

// The unit a key press is on, when the key is one that picks. React Flow
// focuses a unit's wrapper, which carries the unit's id.
export function unitUnderKey(
  key: string,
  target: {
    closest(
      selector: string,
    ): { getAttribute(name: string): string | null } | null;
  } | null,
): string | null {
  if (key !== "Enter" && key !== " ") return null;
  return target?.closest(".react-flow__node")?.getAttribute("data-id") ?? null;
}
