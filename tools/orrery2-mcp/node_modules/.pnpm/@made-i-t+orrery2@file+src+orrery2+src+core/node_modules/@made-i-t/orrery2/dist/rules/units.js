"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.unitsRule = void 0;
exports.normalizeExec = normalizeExec;
const facts_1 = require("../facts");
// One evaluation for everything systemd on a host.
const APPLY = `s: let
  unit = v: { inherit (v) description wantedBy requiredBy after requires requisite wants bindsTo partOf; };
in {
  services = builtins.mapAttrs (n: v: unit v // {
    inherit (v) restartIfChanged stopIfChanged reloadIfChanged;
    exec = v.serviceConfig.ExecStart or null;
    user = v.serviceConfig.User or null;
    type = v.serviceConfig.Type or null;
  }) s.services;
  timers = builtins.mapAttrs (n: v: unit v // {
    calendar = v.timerConfig.OnCalendar or null;
    unit = v.timerConfig.Unit or null;
  }) s.timers;
  targets = builtins.mapAttrs (n: v: unit v) s.targets;
  sockets = builtins.mapAttrs (n: v: unit v) s.sockets;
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
function normalizeExec(exec) {
    const entries = typeof exec === "string"
        ? [exec]
        : Array.isArray(exec)
            ? exec.filter((entry) => typeof entry === "string")
            : [];
    const programs = entries
        .map((entry) => entry
        .trim()
        .replace(/^[-@+!:]+/, "")
        .split(/\s+/)[0] ?? "")
        .filter(Boolean);
    return programs.length > 0 ? programs.join(" ; ") : null;
}
const RELATIONS = [
    ["requires", "requires"],
    ["requisite", "requisite"],
    ["wants", "wants"],
    ["bindsTo", "binds-to"],
    ["partOf", "part-of"],
    ["after", "after"],
];
// The same relation, written on the other unit.
const REVERSED = [
    ["wantedBy", "wants"],
    ["requiredBy", "requires"],
];
function derive(host, raw, rev) {
    const facts = [];
    const source = { kind: "declared", rev };
    const say = (subject, predicate, object) => {
        facts.push({ subject, predicate, object, source });
    };
    const unit = (name) => (0, facts_1.unitId)(host, name);
    // Every unit is a subject, whether or not it runs anything. Whether to draw
    // one is a view's decision; dropping it here would cut a dependency walk
    // short at the first target in the chain.
    const introduce = (name, kind, described) => {
        const id = unit(name);
        say(id, "is", kind);
        say(id, "on", (0, facts_1.hostId)(host));
        if (described.description)
            say(id, "description", described.description);
        const fingerprint = raw.fingerprints[name];
        if (fingerprint)
            say(id, "fingerprint", fingerprint);
        for (const [field, predicate] of RELATIONS) {
            for (const other of described[field] ?? [])
                say(id, predicate, unit(other));
        }
        for (const [field, predicate] of REVERSED) {
            for (const other of described[field] ?? [])
                say(unit(other), predicate, id);
        }
        return id;
    };
    for (const [name, service] of Object.entries(raw.services)) {
        const id = introduce(`${name}.service`, "service", service);
        const exec = normalizeExec(service.exec);
        if (exec)
            say(id, "exec", exec);
        if (service.user)
            say(id, "runs-as", service.user);
        say(id, "lifecycle", service.type === "oneshot" ? "oneshot" : "running");
        say(id, "restart-if-changed", service.restartIfChanged);
        say(id, "stop-if-changed", service.stopIfChanged);
        say(id, "reload-if-changed", service.reloadIfChanged);
    }
    for (const [name, timer] of Object.entries(raw.timers)) {
        const id = introduce(`${name}.timer`, "timer", timer);
        const calendar = Array.isArray(timer.calendar)
            ? timer.calendar.join(", ")
            : timer.calendar;
        if (calendar)
            say(id, "schedule", calendar);
        say(id, "starts", unit(timer.unit ?? `${name}.service`));
    }
    for (const [name, target] of Object.entries(raw.targets))
        introduce(`${name}.target`, "target", target);
    for (const [name, socket] of Object.entries(raw.sockets)) {
        say(introduce(`${name}.socket`, "socket", socket), "starts", unit(`${name}.service`));
    }
    // One statement once: a wants declared from both ends is still one fact.
    const once = new Map(facts.map((fact) => [(0, facts_1.factKey)(fact), fact]));
    return [...once.values()].sort(facts_1.compareFacts);
}
exports.unitsRule = {
    name: "units",
    platform: "nixos",
    reads: { root: "config", attr: "systemd", apply: APPLY },
    derive,
};
//# sourceMappingURL=units.js.map