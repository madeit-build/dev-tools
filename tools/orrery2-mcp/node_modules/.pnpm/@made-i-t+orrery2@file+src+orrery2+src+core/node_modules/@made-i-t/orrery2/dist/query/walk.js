"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CARRIES_A_STOP = void 0;
exports.stops = stops;
exports.needs = needs;
const view_1 = require("./view");
// The relations that carry a stop from one unit to another. `wants` and
// `after` never do: that difference is the reason this tool was rebuilt.
exports.CARRIES_A_STOP = new Set([
    "requires",
    "requisite",
    "binds-to",
    "part-of",
]);
const LEAVES_RUNNING = new Set(["wants", "after"]);
// Breadth first, each unit once, so a cycle ends and the nearest cause is the
// one reported.
function walk(start, next) {
    const rows = [];
    const because = [];
    const reached = new Set([start]);
    const queue = [start];
    for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
        for (const { to, fact } of next(at)) {
            if (reached.has(to))
                continue;
            reached.add(to);
            rows.push({ unit: to, via: fact.predicate, through: at });
            because.push(fact);
            queue.push(to);
        }
    }
    return { rows, because, reached };
}
const byTarget = (a, b) => a.to < b.to ? -1 : a.to > b.to ? 1 : 0;
const INCOMPLETE = "this answer may be missing dependencies";
// What goes down with this unit: everything that requires it, is bound to it
// or is part of it, and everything that does so to those.
function stops(v, unit) {
    const dependents = (at) => (v.pointingAt.get(at) ?? []).filter((fact) => exports.CARRIES_A_STOP.has(fact.predicate))
        .map((fact) => ({ to: fact.subject, fact }))
        .sort(byTarget);
    const { rows, because, reached } = walk(unit, dependents);
    const spared = new Set();
    for (const stopped of reached) {
        for (const fact of v.pointingAt.get(stopped) ?? []) {
            if (LEAVES_RUNNING.has(fact.predicate) && !reached.has(fact.subject))
                spared.add(fact.subject);
        }
    }
    const undefinedUnits = rows.map((row) => row.unit)
        .filter((id) => !(0, view_1.defined)(v, id));
    const notes = [
        ...(spared.size === 0
            ? []
            : [
                `${spared.size} units want or order after these and keep running: ${[...spared].sort().map(view_1.short).join(", ")}`,
            ]),
        ...(undefinedUnits.length === 0
            ? []
            : [
                `named as depending on these but not defined in this flake: ${undefinedUnits.map(view_1.short).join(", ")}`,
            ]),
        ...(0, view_1.gap)(v, unit, "units", INCOMPLETE),
    ];
    return { rows, because, notes };
}
// What this unit goes down with: the same relations, walked forward.
function needs(v, unit) {
    const requirements = (at) => (v.about.get(at) ?? []).filter((fact) => exports.CARRIES_A_STOP.has(fact.predicate))
        .map((fact) => ({ to: fact.object, fact }))
        .sort(byTarget);
    const { rows, because } = walk(unit, requirements);
    const missing = rows.map((row) => row.unit).filter((id) => !(0, view_1.defined)(v, id));
    const notes = [
        ...(missing.length === 0
            ? []
            : [
                `required but not defined in this flake: ${missing.map(view_1.short).join(", ")}`,
            ]),
        ...(0, view_1.gap)(v, unit, "units", INCOMPLETE),
    ];
    return { rows, because, notes };
}
//# sourceMappingURL=walk.js.map