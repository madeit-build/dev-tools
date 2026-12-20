"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.where = where;
exports.show = show;
const view_1 = require("./view");
// Which module declares a thing, and what else that module declares.
function where(v, thing) {
    const because = (v.about.get(thing) ?? []).filter((fact) => fact.predicate === "declared-in");
    const rows = because
        .map((fact) => fact.object)
        .sort()
        .map((module) => ({
        module,
        alsoDeclares: (v.pointingAt.get(module) ?? [])
            .filter((fact) => fact.predicate === "declared-in" && fact.subject !== thing)
            .map((fact) => fact.subject)
            .sort(),
    }));
    // A rule that never ran is a different answer from a unit no module
    // declares, and only the second one is about the unit.
    const unknown = (0, view_1.gap)(v, thing, "provenance", `where ${(0, view_1.short)(thing)} is declared is unknown`);
    const notes = rows.length > 0
        ? []
        : unknown.length > 0
            ? unknown
            : [
                `no module is recorded as declaring ${(0, view_1.short)(thing)}; it may come from a unit file a package ships`,
            ];
    return { rows, because, notes };
}
const order = (a, b) => a.predicate < b.predicate
    ? -1
    : a.predicate > b.predicate
        ? 1
        : String(a.object) < String(b.object)
            ? -1
            : 1;
// Every fact about a thing: what it says of itself, then what others say of it.
function show(v, thing) {
    const out = v.about.get(thing) ?? [];
    const incoming = v.pointingAt.get(thing) ?? [];
    const row = (direction) => (fact) => ({
        direction,
        predicate: fact.predicate,
        object: direction === "out" ? fact.object : fact.subject,
        source: fact.source.kind,
    });
    return {
        rows: [
            ...out.map(row("out")).sort(order),
            ...incoming.map(row("in")).sort(order),
        ],
        because: [...out, ...incoming],
        notes: out.length + incoming.length === 0
            ? [`nothing is known about ${(0, view_1.short)(thing)}`]
            : [],
    };
}
//# sourceMappingURL=lookup.js.map