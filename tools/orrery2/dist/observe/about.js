"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inferChecks = inferChecks;
const facts_1 = require("../facts");
// Shorter than this and a name is a common word: "net", "gpu", "ssh".
const SHORTEST_BASE = 4;
// A label is prose: "the embedder's last run". A name is "hippocampus-embedder".
// Both come apart into the same kind of word.
const words = (text) => text.toLowerCase()
    .replace(/'s\b/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
const names = (text) => text.toLowerCase()
    .split(/[^a-z0-9@._-]+/)
    .map((word) => word.replace(/^[.]+|[.]+$/g, ""))
    .filter(Boolean);
const baseOf = (name) => name.replace(/\.[a-z]+$/, "");
// Which unit a check is about, read from its words. The doctor does not say,
// so this is a guess, and each fact carries the word it was made on so a
// wrong one can be seen for what it is.
function inferChecks(v, observed, rev) {
    const unitsOn = new Map();
    const found = [];
    for (const fact of observed) {
        if (fact.predicate !== "health")
            continue;
        const check = (0, facts_1.parseId)(fact.subject);
        if (check.host === null)
            continue;
        const units = unitsOn.get(check.host) ?? unitsOf(v, check.host);
        unitsOn.set(check.host, units);
        const slash = check.name.indexOf("/");
        const label = check.name.slice(slash + 1);
        const named = new Set(names(label));
        // The doctor's sections are subsystems, so a section's words count
        // toward a unit's name but never stand for a unit they only begin.
        const said = new Set(words(`${check.name.slice(0, slash)} ${label}`));
        const byBase = new Map();
        // A unit named in full settles it for everything sharing its name.
        const settled = new Set();
        for (const unit of units) {
            const name = (0, facts_1.parseId)(unit).name.toLowerCase();
            if (named.has(name)) {
                found.push(inferred(fact.subject, unit, rev, name));
                settled.add(baseOf(name));
                continue;
            }
            const base = baseOf(name);
            const parts = words(base);
            if (base.length < SHORTEST_BASE
                || parts.length === 0
                || !parts.every((part) => said.has(part)))
                continue;
            byBase.set(base, [...(byBase.get(base) ?? []), unit]);
        }
        // A timer and the service it starts share a name. Unless the timer was
        // named in full, the check is about the thing that runs.
        for (const [base, sharing] of byBase) {
            if (settled.has(base))
                continue;
            const service = sharing.find((unit) => unit.endsWith(".service"));
            for (const unit of service ? [service] : sharing)
                found.push(inferred(fact.subject, unit, rev, base));
        }
    }
    const once = new Map(found.map((fact) => [`${fact.subject} ${String(fact.object)}`, fact]));
    return [...once.values()];
}
const unitsOf = (v, host) => (v.pointingAt.get(`host:${host}`) ?? [])
    .filter((fact) => fact.predicate === "on" && (0, facts_1.parseId)(fact.subject).kind === "unit")
    .map((fact) => fact.subject);
const inferred = (check, unit, rev, evidence) => ({
    subject: check,
    predicate: "checks",
    object: unit,
    source: { kind: "inferred", rev, rule: "check-names", evidence },
});
//# sourceMappingURL=about.js.map