import { hostId, parseId, type Fact, type Id, type Predicate } from "../facts";
import { defined, type Answer, type View } from "./view";
import { stops } from "./walk";

export const EFFECTS = [
  "starts",
  "stops and is removed",
  "reloads",
  "stops, then starts",
  "restarts",
  "keeps running on the old definition",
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
  // For a unit stopped by another: whether the new revision starts it again.
  comesBack: boolean | null;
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
const skippedOn = (v: View, host: string): string[] =>
  (v.about.get(hostId(host)) ?? [])
    .filter(
      (held) => held.predicate === "skipped" && held.source.kind === "declared",
    )
    .map((held) => String(held.object));

// NixOS's switch, read off the new unit's own switches.
function effectOf(after: View, unit: Id): Effect {
  if (fact(after, unit, "reload-if-changed")?.object === true) return "reloads";
  if (fact(after, unit, "restart-if-changed")?.object === false)
    return "keeps running on the old definition";
  return fact(after, unit, "stop-if-changed")?.object === false
    ? "restarts"
    : "stops, then starts";
}

const BRINGS_BACK: ReadonlySet<Predicate> = new Set([
  "wants",
  "requires",
  "requisite",
  "binds-to",
]);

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
    if (!was.has(unit)) own.set(unit, "starts");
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
  // running when the stop happens is the old one. Stops first, so a unit
  // reached by both a stop and a restart is reported as stopped.
  const carried = new Map<Id, Change>();
  const carry = (sources: Effect[], effect: Effect): void => {
    for (const [source, sourceEffect] of own) {
      if (!sources.includes(sourceEffect) || !was.has(source)) continue;
      const walked = stops(before, source);
      walked.rows.forEach((row, index) => {
        const mine = own.get(row.unit);
        const goesAnyway =
          mine === "keeps running on the old definition" || mine === "reloads";
        if (
          carried.has(row.unit)
          || !was.has(row.unit)
          || (mine !== undefined && !goesAnyway)
        )
          return;
        because.push(walked.because[index]!);
        carried.set(row.unit, {
          unit: row.unit,
          changed: mine !== undefined,
          effect,
          via: row.via,
          through: row.through,
          comesBack:
            effect === "restarts with it"
              ? true
              : comesBack(after, row.unit, mine !== undefined),
        });
      });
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
      comesBack: null,
    }));
  return [
    ...direct,
    ...[...carried.values()].sort((a, b) => byId(a.unit, b.unit)),
  ];
}

// After the switch NixOS starts its targets again, so a unit something still
// wants or requires comes back. A job only a timer starts does not: it was
// interrupted, and nothing runs it again until its next turn.
function comesBack(after: View, unit: Id, changed: boolean): boolean {
  if (!defined(after, unit)) return false;
  return (
    changed
    || (after.pointingAt.get(unit) ?? []).some((held) =>
      BRINGS_BACK.has(held.predicate),
    )
  );
}

// What switching from one revision to another would do, unit by unit.
export function compare(
  before: View,
  after: View,
  host?: string,
): Answer<Change> {
  const old = hostsOf(before);
  const now = hostsOf(after);
  if (host !== undefined && !old.has(host) && !now.has(host)) {
    return {
      rows: [],
      because: [],
      notes: [`no host named ${host} in either revision`],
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
  return { rows, because: [...new Set(because)], notes };
}
