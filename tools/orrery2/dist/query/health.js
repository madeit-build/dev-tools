"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.healthOf = healthOf;
exports.whyRed = whyRed;
exports.dark = dark;
const facts_1 = require("../facts");
const doctor_1 = require("../observe/doctor");
const view_1 = require("./view");
const walk_1 = require("./walk");
const WORSE = { ok: 0, warn: 1, fail: 2 };
const healthFact = (v, check) => (v.about.get(check) ?? []).find((fact) => fact.predicate === "health");
const seenAt = (fact) => fact.source.kind === "observed" ? fact.source.at : "";
const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// A unit's health is the worst of the checks about it. No check is not the
// same as fine, so that case is null and a caller has to say "unknown".
function healthOf(v, unit) {
    const checks = [];
    for (const link of v.pointingAt.get(unit) ?? []) {
        if (link.predicate !== "checks")
            continue;
        const seen = healthFact(v, link.subject);
        if (seen === undefined)
            continue;
        checks.push({
            check: link.subject,
            status: seen.object,
            inferred: link.source.kind === "inferred",
            at: seenAt(seen),
        });
    }
    checks.sort((a, b) => byId(a.check, b.check));
    const worst = checks.reduce((held, row) => held === null || WORSE[row.status] > WORSE[held] ? row.status : held, null);
    return { status: worst, checks };
}
const onHost = (v, host, kind) => (v.pointingAt.get((0, facts_1.hostId)(host)) ?? [])
    .filter((fact) => fact.predicate === "on" && (0, facts_1.parseId)(fact.subject).kind === kind)
    .map((fact) => fact.subject);
// A host's failing and warning checks, grouped under the nearest unit they
// all need. Ten red rows that share a database are one thing to look at.
function whyRed(v, host) {
    if (!(0, view_1.defined)(v, (0, facts_1.hostId)(host)))
        return {
            rows: [],
            because: [],
            notes: [`no host named ${host} in this snapshot`],
        };
    const checks = [...new Set(onHost(v, host, "check"))].filter((check) => healthFact(v, check) !== undefined);
    const skipped = (v.about.get((0, facts_1.hostId)(host)) ?? []).filter((fact) => fact.predicate === "skipped")
        .map((fact) => String(fact.object));
    const incomplete = skipped.filter((what) => what !== `doctor: ${doctor_1.NO_CHECKS}`)
        .map((what) => `incomplete: ${what}`);
    if (checks.length === 0) {
        // A run with nothing in it is not the same as no run at all.
        const loaded = skipped.some((what) => what.startsWith("doctor: "));
        return {
            rows: [],
            because: [],
            notes: loaded
                ? [
                    `the doctor run loaded for ${host} holds no checks`,
                    ...incomplete.filter((note) => note.startsWith("incomplete: doctor: ")),
                ]
                : [
                    `no doctor run for ${host} is loaded; pass --health ${host}=<sink file>, or --health-url <Prometheus>`,
                ],
        };
    }
    const because = [];
    const reach = new Map();
    const reachOf = (unit) => {
        const held = reach.get(unit);
        if (held)
            return held;
        const walked = (0, walk_1.needs)(v, unit);
        const set = new Set([unit, ...walked.rows.map((row) => row.unit)]);
        reach.set(unit, set);
        return set;
    };
    // A unit whose checks all pass is standing, and so is everything it needs:
    // a hard requirement that was down would have taken it down too. Nothing
    // cleared this way is offered as what the red checks share.
    const cleared = new Set();
    const units = onHost(v, host, "unit");
    // Unless its own checks say otherwise: one passing check on a dependent,
    // itself matched by name, does not outrank a red one on the dependency.
    const itselfRed = new Set(units.filter((unit) => (healthOf(v, unit).status ?? "ok") !== "ok"));
    for (const unit of units) {
        if (healthOf(v, unit).status !== "ok")
            continue;
        for (const needed of reachOf(unit))
            if (!itselfRed.has(needed))
                cleared.add(needed);
    }
    const red = [];
    for (const check of checks.sort(byId)) {
        const seen = healthFact(v, check);
        if (seen.object === "ok")
            continue;
        const links = (v.about.get(check) ?? []).filter((fact) => fact.predicate === "checks");
        const about = links.map((fact) => fact.object).sort(byId);
        because.push(seen, ...links);
        const needed = about.flatMap((unit) => [...reachOf(unit)])
            .filter((unit) => !cleared.has(unit));
        red.push({
            check,
            status: seen.object,
            about,
            reaches: new Set([...about, ...needed]),
        });
    }
    if (red.length === 0)
        return {
            rows: [],
            because: [],
            notes: [
                `nothing is failing or warning on ${host} in this run`,
                ...incomplete,
            ],
        };
    const rows = [];
    let left = red.filter((row) => row.about.length > 0);
    while (left.length > 0) {
        const counts = new Map();
        for (const row of left)
            for (const unit of row.reaches)
                counts.set(unit, (counts.get(unit) ?? 0) + 1);
        // Most checks first. On a tie, the unit that itself needs the most is
        // the nearest one they share: the schema, not the target under it.
        const [shared] = [...counts.keys()].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0)
            || reachOf(b).size - reachOf(a).size
            || byId(a, b));
        const grouped = left.filter((row) => row.reaches.has(shared));
        for (const row of grouped) {
            for (const unit of row.about)
                if (unit !== shared)
                    because.push(...(0, walk_1.needs)(v, unit).because);
        }
        rows.push({
            shared,
            section: null,
            sharedStatus: healthOf(v, shared).status,
            checks: grouped.map(({ check, status, about }) => ({
                check,
                status,
                about,
            })),
        });
        left = left.filter((row) => !row.reaches.has(shared));
    }
    const bySection = new Map();
    for (const { check, status, about } of red) {
        if (about.length > 0)
            continue;
        const name = (0, facts_1.parseId)(check).name;
        const section = name.slice(0, name.indexOf("/"));
        bySection.set(section, [
            ...(bySection.get(section) ?? []),
            { check, status, about },
        ]);
    }
    const unmatched = [...bySection].sort(([a, left], [b, right]) => right.length - left.length || byId(a, b));
    for (const [section, grouped] of unmatched)
        rows.push({ shared: null, section, sharedStatus: null, checks: grouped });
    return {
        rows,
        because: [...new Set(because)],
        notes: [
            "a shared dependency is where to look first, not a diagnosis; which unit a check is about is matched by name",
            "a dependency that a passing check also rests on is not offered as shared",
            ...incomplete,
        ],
    };
}
// Units nothing watches: no check is about them and no person has written
// about them.
function dark(v, host) {
    if (!(0, view_1.defined)(v, (0, facts_1.hostId)(host)))
        return {
            rows: [],
            because: [],
            notes: [`no host named ${host} in this snapshot`],
        };
    const rows = [...new Set(onHost(v, host, "unit"))]
        .filter((unit) => (0, view_1.defined)(v, unit))
        .filter((unit) => !(v.pointingAt.get(unit) ?? []).some((fact) => fact.predicate === "checks"))
        .filter((unit) => !(v.about.get(unit) ?? []).some((fact) => fact.predicate === "note"))
        .sort(byId)
        .map((unit) => ({ unit }));
    // With no run loaded every unit is unwatched, which says nothing.
    const watched = onHost(v, host, "check").length > 0;
    return {
        rows,
        because: [],
        notes: watched
            ? []
            : [
                `no doctor run for ${host} is loaded, so no unit here has a check about it`,
            ],
    };
}
//# sourceMappingURL=health.js.map