"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapOf = mapOf;
const facts_1 = require("../facts");
const health_1 = require("./health");
const STRENGTH = {
    requires: "hard",
    requisite: "hard",
    "binds-to": "hard",
    "part-of": "hard",
    starts: "hard",
    wants: "soft",
    after: "order",
};
const valueOf = (v, id, predicate) => (v.about.get(id) ?? []).find((fact) => fact.predicate === predicate)?.object;
const skippedOn = (v, host) => (v.about.get((0, facts_1.hostId)(host)) ?? []).filter((fact) => fact.predicate === "skipped")
    .map((fact) => String(fact.object))
    .sort();
const byId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
function fleet(v) {
    const units = new Map();
    for (const fact of v.facts) {
        // A check is on a host too, and is not a unit.
        if (fact.predicate !== "on" || (0, facts_1.parseId)(fact.subject).kind !== "unit")
            continue;
        const host = (0, facts_1.parseId)(fact.object).name;
        units.set(host, (units.get(host) ?? 0) + 1);
    }
    const nodes = v.facts
        .filter((fact) => fact.predicate === "is" && fact.object === "host")
        .map((fact) => {
        const name = (0, facts_1.parseId)(fact.subject).name;
        const skipped = skippedOn(v, name);
        return {
            id: fact.subject,
            label: name,
            kind: "host",
            defined: true,
            detail: skipped.length === 0 ? null : `incomplete: ${skipped.join("; ")}`,
            count: units.get(name) ?? 0,
        };
    })
        .sort(byId);
    return { nodes, edges: [], hidden: [], notes: [] };
}
// What the health lens has to say that no unit on the map can.
function healthNotes(v, host) {
    const checks = (v.pointingAt.get((0, facts_1.hostId)(host)) ?? [])
        .filter((fact) => fact.predicate === "on" && (0, facts_1.parseId)(fact.subject).kind === "check")
        .map((fact) => fact.subject);
    if (checks.length === 0)
        return [
            `no doctor run for ${host} is loaded, so nothing here has a health; export with --health ${host}=<sink file>`,
        ];
    const loose = checks.filter((check) => {
        const facts = v.about.get(check) ?? [];
        const status = facts.find((fact) => fact.predicate === "health")?.object;
        return (status !== undefined
            && status !== "ok"
            && !facts.some((fact) => fact.predicate === "checks"));
    }).length;
    if (loose === 0)
        return [];
    return [
        loose === 1
            ? `1 failing or warning check is about no unit orrery could match; why-red ${host} lists it`
            : `${loose} failing or warning checks are about no unit orrery could match; why-red ${host} lists them`,
    ];
}
const HARD = new Set([
    "requires",
    "requisite",
    "binds-to",
    "part-of",
]);
// Kinds that run a program: systemd services, and launchd's two.
const RUNS = new Set(["service", "agent", "daemon"]);
function host(v, name, lens, shown, pinned, comparison) {
    const here = (0, facts_1.hostId)(name);
    const all = new Set((v.pointingAt.get(here) ?? [])
        .filter((fact) => fact.predicate === "on" && (0, facts_1.parseId)(fact.subject).kind === "unit")
        .map((fact) => fact.subject));
    const kind = (id) => String(valueOf(v, id, "is") ?? "unit");
    const isTimer = (id) => kind(id) === "timer";
    const isJob = (id) => RUNS.has(kind(id)) && valueOf(v, id, "lifecycle") === "oneshot";
    const isScaffold = (id) => kind(id) === "target" || kind(id) === "socket";
    const pin = pinned !== undefined && all.has(pinned) ? pinned : undefined;
    // Drawn whatever the switches say: what is selected, and under the health
    // lens anything failing or warning, which is what the lens is for.
    const held = new Set(pin === undefined ? [] : [pin]);
    const health = new Map();
    if (lens === "health") {
        for (const unit of all) {
            const { status, checks } = (0, health_1.healthOf)(v, unit);
            if (status === null)
                continue;
            health.set(unit, {
                status,
                inferred: checks.some((row) => row.inferred),
                at: checks.map((row) => row.at).sort()[0] ?? "",
                checks: checks.length,
            });
            if (status !== "ok")
                held.add(unit);
        }
    }
    // Under the deploy lens: what a switch would do to each unit, and every
    // unit it touches is drawn, since those are what the lens is for.
    const change = new Map();
    const removed = [];
    // A host the comparison did not look at has no "untouched" to show.
    const compared = lens === "deploy"
        && comparison !== undefined
        && comparison.compared.includes(name);
    if (compared) {
        for (const row of comparison?.rows ?? []) {
            if ((0, facts_1.parseId)(row.unit).host !== name)
                continue;
            if (!all.has(row.unit)) {
                removed.push((0, facts_1.parseId)(row.unit).name);
                continue;
            }
            change.set(row.unit, {
                effect: row.effect,
                changed: row.changed,
                through: row.through,
                comesBack: row.comesBack,
            });
            held.add(row.unit);
        }
    }
    // By kind first, timers aside.
    const candidates = new Set([...all].filter((id) => !isTimer(id)
        && (shown.jobs || !isJob(id))
        && (shown.targets || !isScaffold(id))));
    // What is selected is always drawn, whatever the switches say: a selection
    // that is not on the map is disorienting.
    for (const unit of held)
        candidates.add(unit);
    // Then by need. Whatever a drawn unit hard-requires is drawn too, whatever
    // its kind and all the way down: a running service that requires a one-shot
    // schema job is exactly the chain that explains a stop, and hiding the job
    // would hide the explanation.
    const close = () => {
        const queue = [...candidates];
        for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
            for (const fact of v.about.get(at) ?? []) {
                const needed = fact.object;
                if (HARD.has(fact.predicate)
                    && all.has(needed)
                    && !candidates.has(needed)) {
                    candidates.add(needed);
                    queue.push(needed);
                }
            }
        }
    };
    close();
    // A timer is drawn beside what it starts. One that starts nothing the flake
    // defines has nothing to stand beside, so it follows the jobs switch.
    for (const timer of all) {
        if (!isTimer(timer))
            continue;
        const target = valueOf(v, timer, "starts");
        const beside = target !== undefined && all.has(target);
        if (beside ? candidates.has(target) : shown.jobs)
            candidates.add(timer);
    }
    close();
    const edges = [];
    // Named by a drawn unit and left out: a mount or target the flake does not
    // define, and a unit on another host. Each is counted or said.
    const scaffoldLeftOut = new Set();
    const elsewhere = [];
    for (const from of candidates) {
        for (const fact of v.about.get(from) ?? []) {
            const strength = STRENGTH[fact.predicate];
            if (strength === undefined || (strength === "order" && !shown.ordering))
                continue;
            const to = fact.object;
            if (candidates.has(to)) {
                edges.push({ from, to, predicate: fact.predicate, strength });
                continue;
            }
            if (strength === "order" || all.has(to))
                continue;
            const target = (0, facts_1.parseId)(to);
            if (target.host !== name) {
                elsewhere.push(`${(0, facts_1.parseId)(from).name} ${fact.predicate} ${target.host}/${target.name}`);
            }
            else if (shown.targets || target.name.endsWith(".service")) {
                edges.push({ from, to, predicate: fact.predicate, strength });
            }
            else {
                scaffoldLeftOut.add(to);
            }
        }
    }
    // Quiet: joined to nothing else that is drawn. Sequence alone does not count.
    const joined = new Set();
    for (const edge of edges) {
        if (edge.strength === "order")
            continue;
        joined.add(edge.from).add(edge.to);
    }
    const quiet = new Set([...candidates].filter((id) => !joined.has(id) && !held.has(id)));
    // Leaving out what stands alone only helps beside what is connected. On a
    // host where nothing is, a Mac's launchd jobs for one, it would leave an
    // empty map.
    // Read from the facts, never from what is drawn, so no switch or selection
    // changes it: turning jobs on must not make a drawn unit vanish.
    // Only a tie between two of the units drawn by default counts. One to a
    // job, a target or another host draws no line here until a switch is on.
    const plain = (id) => all.has(id) && !isTimer(id) && !isJob(id) && !isScaffold(id);
    const tied = (fact) => (STRENGTH[fact.predicate] ?? "order") !== "order"
        && plain(fact.subject)
        && plain(fact.object);
    const alone = ![...all].some((id) => (v.about.get(id) ?? []).some(tied));
    const drawn = new Set([
        ...joined,
        ...(shown.quiet || alone ? quiet : []),
        ...held,
    ]);
    const kept = edges.filter((edge) => drawn.has(edge.from) && drawn.has(edge.to));
    const nodes = [...drawn].map((id) => {
        const isDefined = all.has(id);
        const detail = isDefined
            ? ((isTimer(id) ? null : valueOf(v, id, "description")) ?? valueOf(v, id, "schedule")
                ?? null)
            : "not defined in this flake; systemd or a package provides it";
        return {
            id,
            label: (0, facts_1.parseId)(id).name,
            kind: isDefined ? kind(id) : "unit",
            defined: isDefined,
            detail: detail === null ? null : String(detail),
            ...(lens === "health" ? { health: health.get(id) ?? null } : {}),
            ...(compared ? { change: change.get(id) ?? null } : {}),
        };
    });
    // Every unit the flake defines here is drawn, or counted once under the
    // reason it was left out. That is the whole of "nothing dropped silently".
    const left = { jobs: 0, targets: 0, quiet: 0 };
    for (const id of all) {
        if (drawn.has(id))
            continue;
        if (quiet.has(id))
            left.quiet += 1;
        else if (isScaffold(id))
            left.targets += 1;
        else
            left.jobs += 1;
    }
    const hidden = [
        {
            reason: "jobs that run once, and timers",
            count: left.jobs,
            toggle: "jobs",
            counts: "defined",
        },
        {
            reason: "targets and sockets",
            count: left.targets,
            toggle: "targets",
            counts: "defined",
        },
        {
            reason: "mounts and targets that systemd or a package provides",
            count: scaffoldLeftOut.size,
            toggle: "targets",
            counts: "undefined",
        },
        {
            reason: "units nothing here depends on and that depend on nothing here",
            count: left.quiet,
            toggle: "quiet",
            counts: "defined",
        },
    ].filter((entry) => entry.count > 0);
    const far = [...new Set(elsewhere)].sort();
    const notes = [
        ...skippedOn(v, name).map((skip) => `incomplete: ${skip}`),
        ...(far.length === 0
            ? []
            : [
                far.length === 1
                    ? `1 relation points at a unit on another host and is not drawn: ${far[0]}`
                    : `${far.length} relations point at units on other hosts and are not drawn: ${far.join("; ")}`,
            ]),
    ];
    if (lens === "deploy") {
        const gone = removed.sort();
        // The comparison's own words come along: its caveat, and for a host it
        // did not compare, why not.
        const about = (comparison?.notes ?? []).filter((note) => compared
            ? !/ (is not compared|is only in the) /.test(note)
            : note.startsWith(`${name} `));
        const said = comparison === undefined
            ? ["no comparison is loaded; export with --against <rev>"]
            : gone.length === 0
                ? about
                : [
                    ...about,
                    `${gone.length} ${gone.length === 1 ? "unit stops and is removed, and is" : "units stop and are removed, and are"} not on this map of the new revision: ${gone.join(", ")}`,
                ];
        return {
            nodes: nodes.sort(byId),
            edges: sorted(kept),
            hidden,
            notes: [...notes, ...said],
        };
    }
    if (lens === "health")
        return {
            nodes: nodes.sort(byId),
            edges: sorted(kept),
            hidden,
            notes: [...notes, ...healthNotes(v, name)],
        };
    if (lens === "runtime")
        return { nodes: nodes.sort(byId), edges: sorted(kept), hidden, notes };
    // Declaration: the same units, and what code put each one there.
    const declared = [];
    const modules = new Map();
    for (const id of drawn) {
        for (const fact of v.about.get(id) ?? []) {
            if (fact.predicate !== "declared-in")
                continue;
            const module = fact.object;
            const outside = valueOf(v, module, "is") === "input module";
            const path = (0, facts_1.parseId)(module).name;
            modules.set(module, {
                id: module,
                label: outside ? path.replace(/^input\//, "") : path,
                kind: outside ? "input module" : "module",
                defined: true,
                detail: outside ? "from an input, not this flake" : null,
            });
            declared.push({
                from: id,
                to: module,
                predicate: "declared-in",
                strength: "declared",
            });
        }
    }
    return {
        nodes: [...nodes, ...modules.values()].sort(byId),
        edges: sorted(declared),
        hidden,
        notes,
    };
}
function sorted(edges) {
    const key = (edge) => `${edge.from}\u0000${edge.to}\u0000${edge.predicate}`;
    const once = new Map(edges.map((edge) => [key(edge), edge]));
    return [...once.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([, edge]) => edge);
}
function mapOf(v, place, lens, shown, pinned, 
// For the deploy lens: what `compare` said about the switch being drawn.
comparison) {
    return place.kind === "fleet"
        ? fleet(v)
        : host(v, place.host, lens, shown, pinned, comparison);
}
//# sourceMappingURL=map.js.map