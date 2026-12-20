"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EFFECTS = void 0;
exports.compare = compare;
const facts_1 = require("../facts");
const view_1 = require("./view");
const walk_1 = require("./walk");
exports.EFFECTS = [
    "is new",
    "stops and is removed",
    "reloads",
    "stops, then starts",
    "restarts",
    "keeps running on the old definition",
    "is started again, never stopped",
    "stops with it",
    "restarts with it",
];
const fact = (v, id, predicate) => (v.about.get(id) ?? []).find((held) => held.predicate === predicate);
const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const hostsOf = (v) => new Set(v.facts.filter((held) => held.predicate === "is" && held.object === "host")
    .map((held) => (0, facts_1.parseId)(held.subject).name));
const unitsOn = (v, host) => (v.pointingAt.get((0, facts_1.hostId)(host)) ?? [])
    .filter((held) => held.predicate === "on"
    && (0, facts_1.parseId)(held.subject).kind === "unit"
    && (0, view_1.defined)(v, held.subject))
    .map((held) => held.subject);
// A snapshot from before platforms were recorded says nothing, and every
// host it could hold units for was NixOS.
const nixos = (v, host) => (v.about.get((0, facts_1.hostId)(host)) ?? []).every((held) => held.predicate !== "platform" || held.object === "nixos");
const skippedOn = (v, host) => (v.about.get((0, facts_1.hostId)(host)) ?? [])
    .filter((held) => held.predicate === "skipped" && held.source.kind === "declared")
    .map((held) => String(held.object));
// What NixOS's switch does with a unit whose definition changed, by what
// kind of unit it is. Read from switch-to-configuration-ng, not remembered.
function effectOf(after, unit) {
    // A target is started again so it pulls in what is new. It is not stopped.
    if (unit.endsWith(".target"))
        return "is started again, never stopped";
    // The switch does nothing for a changed socket.
    if (unit.endsWith(".socket"))
        return "keeps running on the old definition";
    // Stop-then-start is for services only: nothing else has an ExecStop.
    if (!unit.endsWith(".service"))
        return "restarts";
    if (fact(after, unit, "reload-if-changed")?.object === true)
        return "reloads";
    if (fact(after, unit, "restart-if-changed")?.object === false)
        return "keeps running on the old definition";
    return fact(after, unit, "stop-if-changed")?.object === false
        ? "restarts"
        : "stops, then starts";
}
// After the switch NixOS starts its active targets again, so a unit that
// something still wants or requires is pulled back in. A job only a timer
// starts is not: it was interrupted, and nothing runs it until its next turn.
const BRINGS_BACK = new Set([
    "wants",
    "requires",
    "requisite",
    "binds-to",
]);
const wanted = (after, unit) => (0, view_1.defined)(after, unit)
    && (after.pointingAt.get(unit) ?? []).some((held) => BRINGS_BACK.has(held.predicate));
function hostChanges(before, after, host, because) {
    const was = new Set(unitsOn(before, host));
    const is = new Set(unitsOn(after, host));
    const own = new Map();
    for (const unit of [...new Set([...was, ...is])].sort(byId)) {
        if (!was.has(unit))
            own.set(unit, "is new");
        else if (!is.has(unit))
            own.set(unit, "stops and is removed");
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
    const carried = new Map();
    const carry = (sources, effect) => {
        let frontier = [...own].filter(([unit, mine]) => sources.includes(mine) && was.has(unit))
            .map(([unit]) => unit);
        const seen = new Set(frontier);
        while (frontier.length > 0) {
            const next = [];
            for (const through of frontier) {
                for (const held of before.pointingAt.get(through) ?? []) {
                    const unit = held.subject;
                    if (!walk_1.CARRIES_A_STOP.has(held.predicate)
                        || seen.has(unit)
                        || !was.has(unit))
                        continue;
                    seen.add(unit);
                    const mine = own.get(unit);
                    // A unit with its own stop or restart is already said. One that
                    // would have reloaded or been left alone goes down all the same.
                    const goesAnyway = mine === undefined
                        || mine === "keeps running on the old definition"
                        || mine === "reloads"
                        || mine === "is started again, never stopped";
                    if (carried.has(unit) || !goesAnyway)
                        continue;
                    because.push(held);
                    carried.set(unit, {
                        unit,
                        changed: mine !== undefined,
                        effect,
                        via: held.predicate,
                        through,
                        comesBack: effect === "restarts with it" ? true : wanted(after, unit),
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
        .map(([unit, effect]) => ({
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
function compare(before, after, host) {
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
    const notes = [];
    const because = [];
    const rows = [];
    const compared = [];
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
                notes.push(`${name} is not compared: orrery knows what NixOS's switch does, not launchd's`);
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
        notes.unshift(rows.length === 0
            ? `nothing declared on ${compared.join(", ")} differs between these revisions`
            : "this is what is declared, not what is running: a job that is not running at the switch is not interrupted");
    }
    return { rows, because: [...new Set(because)], notes, compared };
}
//# sourceMappingURL=compare.js.map