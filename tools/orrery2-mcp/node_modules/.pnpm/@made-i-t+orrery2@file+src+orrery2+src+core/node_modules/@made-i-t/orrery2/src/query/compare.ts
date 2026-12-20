import { hostId, parseId, type Fact, type Id, type Predicate } from "../facts";
import { defined, type Answer, type View } from "./view";
import { CARRIES_A_STOP } from "./walk";

export const EFFECTS = [
  "is new",
  "stops and is removed",
  "reloads",
  "stops, then starts",
  "restarts",
  "keeps running on the old definition",
  "is started again, never stopped",
  "stops with it",
  "restarts with it",
] as const;
export type Effect = (typeof EFFECTS)[number];

export interface Change {
  unit: Id;
  // Its own definition differs, as against going down with something else.
  changed: boolean;
  effect: Effect;
  // For a unit that goes with another: the relation, and the unit.
  via: Predicate | null;
  through: Id | null;
  // For a new unit, and for one stopped by another: whether something in
  // the new revision wants it, which is what would start it. Null otherwise.
  comesBack: boolean | null;
}

// An answer, and which hosts it is an answer about. A host left out was not
// found unchanged: it was not looked at.
export interface Comparison extends Answer<Change> {
  compared: string[];
}

const fact = (v: View, id: Id, predicate: Predicate): Fact | undefined =>
  (v.about.get(id) ?? []).find((held) => held.predicate === predicate);
const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const hostsOf = (v: View): Set<string> =>
  new Set(
    v.facts.filter((held) => held.predicate === "is" && held.object === "host")
           .map((held) => parseId(held.subject).name),
  );
const unitsOn = (v: View, host: string): Id[] =>
  (v.pointingAt.get(hostId(host)) ?? [])
    .filter(
      (held) =>
        held.predicate === "on"
        && parseId(held.subject).kind === "unit"
        && defined(v, held.subject),
    )
    .map((held) => held.subject);
// A snapshot from before platforms were recorded says nothing, and every
// host it could hold units for was NixOS.
const nixos = (v: View, host: string): boolean =>
  (v.about.get(hostId(host)) ?? []).every(
    (held) => held.predicate !== "platform" || held.object === "nixos",
  );
const skippedOn = (v: View, host: string): string[] =>
  (v.about.get(hostId(host)) ?? [])
    .filter(
      (held) => held.predicate === "skipped" && held.source.kind === "declared",
    )
    .map((held) => String(held.object));

// What NixOS's switch does with a unit whose definition changed, by what
// kind of unit it is. Read from switch-to-configuration-ng, not remembered.
function effectOf(after: View, unit: Id): Effect {
  // A target is started again so it pulls in what is new. It is not stopped.
  if (unit.endsWith(".target")) return "is started again, never stopped";
  // The switch does nothing for a changed socket.
  if (unit.endsWith(".socket")) return "keeps running on the old definition";
  // Stop-then-start is for services only: nothing else has an ExecStop.
  if (!unit.endsWith(".service")) return "restarts";
  if (fact(after, unit, "reload-if-changed")?.object === true) return "reloads";
  if (fact(after, unit, "restart-if-changed")?.object === false)
    return "keeps running on the old definition";
  return fact(after, unit, "stop-if-changed")?.object === false
    ? "restarts"
    : "stops, then starts";
}

// After the switch NixOS starts its active targets again, so a unit that
// something still wants or requires is pulled back in. A job only a timer
// starts is not: it was interrupted, and nothing runs it until its next turn.
const BRINGS_BACK: ReadonlySet<Predicate> = new Set([
  "wants",
  "requires",
  "requisite",
  "binds-to",
]);
const wanted = (after: View, unit: Id): boolean =>
  defined(after, unit)
  && (after.pointingAt.get(unit) ?? []).some((held) =>
    BRINGS_BACK.has(held.predicate),
  );

function hostChanges(
  before: View,
  after: View,
  host: string,
  because: Fact[],
): Change[] {
  const was = new Set(unitsOn(before, host));
  const is = new Set(unitsOn(after, host));
  const own = new Map<Id, Effect>();

  for (const unit of [...new Set([...was, ...is])].sort(byId)) {
    if (!was.has(unit)) own.set(unit, "is new");
    else if (!is.has(unit)) own.set(unit, "stops and is removed");
    else {
      // Store hashes are scrubbed from every other string, so a fingerprint
      // is the only thing that can say a unit changed. With one missing on
      // either side there is nothing to compare, and silence beats a guess.
      const old = fact(before, unit, "fingerprint");
      const now = fact(after, unit, "fingerprint");
      if (old === undefined || now === undefined || old.object === now.object)
        continue;
      because.push(old, now);
      own.set(unit, effectOf(after, unit));
    }
  }

  // A stop travels through the old revision's relations: the system that is
  // running when the stop happens is the old one. All sources step outward
  // together, so each unit is listed under the nearest one it goes with.
  // Stops first, so a unit reached by both a stop and a restart is stopped.
  const carried = new Map<Id, Change>();
  const carry = (
    sources: Effect[],
    effect: "stops with it" | "restarts with it",
  ): void => {
    let frontier = [...own].filter(([unit, mine]) => sources.includes(mine) && was.has(unit))
                           .map(([unit]) => unit);
    const seen = new Set(frontier);
    while (frontier.length > 0) {
      const next: Id[] = [];
      for (const through of frontier) {
        for (const held of before.pointingAt.get(through) ?? []) {
          const unit = held.subject;
          if (
            !CARRIES_A_STOP.has(held.predicate)
            || seen.has(unit)
            || !was.has(unit)
          )
            continue;
          seen.add(unit);
          const mine = own.get(unit);
          // A unit with its own stop or restart is already said. One that
          // would have reloaded or been left alone goes down all the same.
          const goesAnyway = mine === undefined
                             || mine === "keeps running on the old definition"
                             || mine === "reloads"
                             || mine === "is started again, never stopped";
          if (carried.has(unit) || !goesAnyway) continue;
          because.push(held);
          carried.set(unit, {
            unit,
            changed: mine !== undefined,
            effect,
            via: held.predicate,
            through,
            comesBack:
              effect === "restarts with it" ? true : wanted(after, unit),
          });
          next.push(unit);
        }
      }
      frontier = next.sort(byId);
    }
  };
  carry(["stops and is removed", "stops, then starts"], "stops with it");
  carry(["restarts"], "restarts with it");

  const direct = [...own]
    .filter(([unit]) => !carried.has(unit))
    .map(([unit, effect]): Change => ({
      unit,
      changed: true,
      effect,
      via: null,
      through: null,
      comesBack: effect === "is new" ? wanted(after, unit) : null,
    }));
  return [
    ...direct,
    ...[...carried.values()].sort((a, b) => byId(a.unit, b.unit)),
  ];
}

// What switching from one revision to another would do, unit by unit.
export function compare(before: View, after: View, host?: string): Comparison {
  const old = hostsOf(before);
  const now = hostsOf(after);
  if (host !== undefined && !old.has(host) && !now.has(host)) {
    return {
      rows: [],
      because: [],
      notes: [`no host named ${host} in either revision`],
      compared: [],
    };
  }
  const asked = [...new Set([...old, ...now])].filter((name) => host === undefined || name === host)
                                              .sort(byId);
  const notes: string[] = [];
  const because: Fact[] = [];
  const rows: Change[] = [];
  const compared: string[] = [];
  for (const name of asked) {
    if (!old.has(name))
      notes.push(`${name} is only in the newer revision, and is not compared`);
    else if (!now.has(name))
      notes.push(`${name} is only in the older revision, and is not compared`);
    else {
      const skipped = [
        ...new Set([...skippedOn(before, name), ...skippedOn(after, name)]),
      ];
      if (!nixos(before, name) || !nixos(after, name)) {
        notes.push(
          `${name} is not compared: orrery knows what NixOS's switch does, not launchd's`,
        );
        continue;
      }
      if (skipped.length > 0) {
        notes.push(`${name} is not compared: ${skipped.join("; ")}`);
        continue;
      }
      compared.push(name);
      rows.push(...hostChanges(before, after, name, because));
    }
  }
  if (compared.length > 0) {
    notes.unshift(
      rows.length === 0
        ? `nothing declared on ${compared.join(", ")} differs between these revisions`
        : "this is what is declared, not what is running: a job that is not running at the switch is not interrupted",
    );
  }
  return { rows, because: [...new Set(because)], notes, compared };
}
