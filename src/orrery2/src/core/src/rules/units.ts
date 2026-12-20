import {
  compareFacts,
  factKey,
  hostId,
  unitId,
  type Fact,
  type Id,
  type Predicate,
  type Value,
} from "../facts";
import type { Rule } from "./rule";

interface RawService {
  description: string;
  wantedBy: string[];
  requiredBy: string[];
  after: string[];
  requires: string[];
  wants: string[];
  bindsTo: string[];
  partOf: string[];
  restartIfChanged: boolean;
  stopIfChanged: boolean;
  reloadIfChanged: boolean;
  // A string, null, or a list: systemd lets ExecStart repeat, and an empty
  // entry resets what came before it. NixOS passes that straight through.
  exec: unknown;
  user: string | null;
  type: string | null;
}

export interface RawSystemd {
  services: Record<string, RawService>;
  timers: Record<
    string,
    {
      description: string;
      wantedBy: string[];
      calendar: string | string[] | null;
      unit: string | null;
    }
  >;
  targets: Record<
    string,
    {
      description: string;
      requires: string[];
      wants: string[];
      after: string[];
    }
  >;
  sockets: Record<string, { description: string; wantedBy: string[] }>;
  // By full unit name. A hash of the rendered unit, taken inside Nix, so the
  // hash leaves the evaluation and the unit's text does not.
  fingerprints: Record<string, string | null>;
}

// One evaluation for everything systemd on a host.
const APPLY = `s: {
  services = builtins.mapAttrs (n: v: {
    inherit (v) description wantedBy requiredBy after requires wants bindsTo partOf restartIfChanged stopIfChanged reloadIfChanged;
    exec = v.serviceConfig.ExecStart or null;
    user = v.serviceConfig.User or null;
    type = v.serviceConfig.Type or null;
  }) s.services;
  timers = builtins.mapAttrs (n: v: {
    inherit (v) description wantedBy;
    calendar = v.timerConfig.OnCalendar or null;
    unit = v.timerConfig.Unit or null;
  }) s.timers;
  targets = builtins.mapAttrs (n: v: { inherit (v) description requires wants after; }) s.targets;
  sockets = builtins.mapAttrs (n: v: { inherit (v) description wantedBy; }) s.sockets;
  fingerprints = builtins.mapAttrs (n: v: if v.text == null then null else builtins.hashString "sha256" v.text) s.units;
}`;

// The program each ExecStart line runs, and none of its arguments.
//
// Arguments are free-form text, and free-form text cannot be allowlisted: a
// secret can sit in a flag, an assignment, a URL or a header, quoted or not.
// The program's name is what a map needs; the rest never reaches a fact.
//
// Null when nothing real is left, so a unit with no command gets no exec
// fact. systemd lets ExecStart repeat, an empty entry resets what came
// before it, and a line may lead with the prefixes - @ + ! :.
export function normalizeExec(exec: unknown): string | null {
  const entries =
    typeof exec === "string"
      ? [exec]
      : Array.isArray(exec)
        ? exec.filter((entry): entry is string => typeof entry === "string")
        : [];
  const programs = entries
    .map(
      (entry) =>
        entry
          .trim()
          .replace(/^[-@+!:]+/, "")
          .split(/\s+/)[0] ?? "",
    )
    .filter(Boolean);
  return programs.length > 0 ? programs.join(" ; ") : null;
}

function derive(host: string, raw: RawSystemd, rev: string): Fact[] {
  const facts: Fact[] = [];
  const source = { kind: "declared", rev } as const;
  const say = (subject: Id, predicate: Predicate, object: Id | Value): void => {
    facts.push({ subject, predicate, object, source });
  };
  const unit = (name: string): Id => unitId(host, name);

  // Every unit is a subject, whether or not it runs anything. Whether to draw
  // one is a view's decision; dropping it here would cut a dependency walk
  // short at the first target in the chain.
  const introduce = (name: string, kind: string, description: string): Id => {
    const id = unit(name);
    say(id, "is", kind);
    say(id, "on", hostId(host));
    if (description) say(id, "description", description);
    const fingerprint = raw.fingerprints[name];
    if (fingerprint) say(id, "fingerprint", fingerprint);
    return id;
  };
  const relate = (id: Id, predicate: Predicate, names: string[]): void => {
    for (const name of names) say(id, predicate, unit(name));
  };
  // wantedBy and requiredBy are the same relation, written on the other unit.
  const reverse = (id: Id, predicate: Predicate, names: string[]): void => {
    for (const name of names) say(unit(name), predicate, id);
  };

  for (const [name, service] of Object.entries(raw.services)) {
    const id = introduce(`${name}.service`, "service", service.description);
    const exec = normalizeExec(service.exec);
    if (exec) say(id, "exec", exec);
    if (service.user) say(id, "runs-as", service.user);
    say(id, "lifecycle", service.type === "oneshot" ? "oneshot" : "running");
    say(id, "restart-if-changed", service.restartIfChanged);
    say(id, "stop-if-changed", service.stopIfChanged);
    say(id, "reload-if-changed", service.reloadIfChanged);
    relate(id, "requires", service.requires);
    relate(id, "wants", service.wants);
    relate(id, "binds-to", service.bindsTo);
    relate(id, "part-of", service.partOf);
    relate(id, "after", service.after);
    reverse(id, "wants", service.wantedBy);
    reverse(id, "requires", service.requiredBy);
  }

  for (const [name, timer] of Object.entries(raw.timers)) {
    const id = introduce(`${name}.timer`, "timer", timer.description);
    const calendar = Array.isArray(timer.calendar)
      ? timer.calendar.join(", ")
      : timer.calendar;
    if (calendar) say(id, "schedule", calendar);
    say(id, "starts", unit(timer.unit ?? `${name}.service`));
    reverse(id, "wants", timer.wantedBy);
  }

  for (const [name, target] of Object.entries(raw.targets)) {
    const id = introduce(`${name}.target`, "target", target.description);
    relate(id, "requires", target.requires);
    relate(id, "wants", target.wants);
    relate(id, "after", target.after);
  }

  for (const [name, socket] of Object.entries(raw.sockets)) {
    const id = introduce(`${name}.socket`, "socket", socket.description);
    say(id, "starts", unit(`${name}.service`));
    reverse(id, "wants", socket.wantedBy);
  }

  // One statement once: a wants declared from both ends is still one fact.
  const once = new Map(facts.map((fact) => [factKey(fact), fact]));
  return [...once.values()].sort(compareFacts);
}

export const unitsRule: Rule<RawSystemd> = {
  name: "units",
  platform: "nixos",
  reads: { root: "config", attr: "systemd", apply: APPLY },
  derive,
};
