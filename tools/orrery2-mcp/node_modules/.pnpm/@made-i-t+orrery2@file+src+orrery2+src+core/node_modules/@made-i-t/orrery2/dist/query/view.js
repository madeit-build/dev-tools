"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.short = exports.defined = void 0;
exports.view = view;
exports.resolve = resolve;
exports.gap = gap;
const facts_1 = require("../facts");
function view(facts) {
    const about = new Map();
    const pointingAt = new Map();
    const add = (index, key, fact) => {
        const held = index.get(key);
        if (held)
            held.push(fact);
        else
            index.set(key, [fact]);
    };
    for (const fact of facts) {
        add(about, fact.subject, fact);
        if ((0, facts_1.isRelation)(fact.predicate) && (0, facts_1.isId)(fact.object))
            add(pointingAt, fact.object, fact);
    }
    return { facts, about, pointingAt };
}
const defined = (v, id) => (v.about.get(id) ?? []).some((fact) => fact.predicate === "is");
exports.defined = defined;
// A unit's name without its host, for a note a person reads.
const short = (id) => (0, facts_1.parseId)(id).name;
exports.short = short;
// What a person typed, as ids: a full id, "host/name", or a bare name. A
// service may be named without its suffix. Several ids come back when the
// name is on several hosts, and the caller decides what to do about that.
// What a person typed, as ids: a full id, "host/name", or a bare name. A
// service may be named without its suffix. Several ids come back when the
// name is on several hosts, and the caller decides what to do about that.
// Kinds a person names without the suffix: the ones that run a program.
const BARE = ["service", "agent", "daemon"];
function resolve(v, typed) {
    const known = new Set([...v.about.keys(), ...v.pointingAt.keys()]);
    if (known.has(typed))
        return [typed];
    // A module's path holds slashes of its own, so it is tried whole before
    // the first slash is read as the end of a host's name.
    const whole = [...known].filter((id) => {
        const parsed = (0, facts_1.parseId)(id);
        return parsed.host === null && parsed.name === typed;
    });
    if (whole.length > 0)
        return whole.sort();
    const slash = typed.indexOf("/");
    const host = slash > 0 ? typed.slice(0, slash) : null;
    const name = slash > 0 ? typed.slice(slash + 1) : typed;
    return [...known]
        .filter((id) => {
        const parsed = (0, facts_1.parseId)(id);
        if (parsed.host === null)
            return false;
        if (host !== null && parsed.host !== host)
            return false;
        return (parsed.name === name
            || BARE.some((suffix) => parsed.name === `${name}.${suffix}`));
    })
        .sort();
}
// A rule that did not run on a thing's host, as a note for an answer that
// depended on it. An answer built on a gap says so; it never reads as "no".
function gap(v, thing, rule, consequence) {
    const host = (0, facts_1.parseId)(thing).host;
    if (host === null)
        return [];
    return (v.about.get(`host:${host}`) ?? [])
        .filter((fact) => fact.predicate === "skipped"
        && String(fact.object).startsWith(`${rule}:`))
        .map((fact) => `the ${rule} rule was skipped on ${host} (${String(fact.object)}), so ${consequence}`);
}
//# sourceMappingURL=view.js.map