"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.launchdRule = void 0;
const facts_1 = require("../facts");
// One evaluation for everything launchd on a host, so two jobs of one name
// are seen together. Every launchd option exists with the value null when
// unset, so `or` alone never fires: each read checks for null as well.
const APPLY = `c: let
  nn = x: d: if x == null then d else x;
  job = enable: j: let
    arguments = nn (j.ProgramArguments or null) [];
    keep = j.KeepAlive or null;
  in {
    inherit enable;
    program = if (j.Program or null) != null then j.Program
      else if arguments == [] then null else builtins.head arguments;
    keepAlive = keep == true || builtins.isAttrs keep;
    runAtLoad = j.RunAtLoad or null;
    interval = j.StartInterval or null;
    calendar = !(builtins.elem (j.StartCalendarInterval or null) [ null [ ] ]);
    watchPaths = builtins.length (nn (j.WatchPaths or null) []);
    user = j.UserName or null;
    fingerprint = builtins.hashString "sha256" (builtins.toJSON j);
  };
  jobs = builtins.mapAttrs (n: v: job true v.serviceConfig);
in {
  daemons = jobs c.launchd.daemons;
  agents = jobs c.launchd.agents;
  user = jobs c.launchd.user.agents;
  home = if !(c ? home-manager) then null else builtins.mapAttrs (name: user:
    builtins.mapAttrs (n: v: job ((user.launchd.enable or true) && v.enable) v.config)
      user.launchd.agents) c.home-manager.users;
}`;
function startedBy(job) {
    const starts = [
        job.interval ? `every ${job.interval}s` : null,
        job.watchPaths > 0 ? `${job.watchPaths} watched paths` : null,
        job.calendar ? "on a calendar" : null,
        job.runAtLoad ? "at load" : null,
    ].filter((start) => start !== null);
    return starts.length > 0 ? starts.join(", ") : "on demand";
}
function describe(host, rev, name, kind, job, runsAs) {
    const source = { kind: "declared", rev };
    const id = (0, facts_1.unitId)(host, `${name}.${kind}`);
    const facts = [];
    const say = (predicate, object) => {
        facts.push({ subject: id, predicate, object, source });
    };
    if (!job.enable) {
        say("skipped", "agent disabled");
        return facts;
    }
    say("is", kind);
    say("on", (0, facts_1.hostId)(host));
    if (job.program)
        say("exec", job.program);
    // launchd has no oneshot type. A job it keeps alive is a running thing;
    // any other is started by something, does its work and exits.
    say("lifecycle", job.keepAlive ? "running" : "oneshot");
    if (!job.keepAlive || job.runAtLoad)
        say("schedule", startedBy(job));
    if (runsAs)
        say("runs-as", runsAs);
    if (job.fingerprint)
        say("fingerprint", job.fingerprint);
    return facts;
}
const named = (jobs) => Object.entries(jobs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
function derive(host, raw, rev) {
    const agents = [
        ...named(raw.agents).map(([name, job]) => [
            name,
            "system",
            job,
            job.user,
        ]),
        ...named(raw.user).map(([name, job]) => [
            name,
            "user",
            job,
            job.user,
        ]),
        ...named(raw.home ?? {}).flatMap(([user, jobs]) => named(jobs).map(([name, job]) => [name, user, job, user])),
    ];
    // The first to declare a name keeps it bare. A later one is named after
    // whose it is, and numbered when that is somebody's name as well. Every
    // declared name is taken before any is made up: ids must not collide.
    const taken = new Set(agents.map(([name]) => name));
    const kept = new Set();
    const unique = (name, whose) => {
        if (!kept.has(name)) {
            kept.add(name);
            return name;
        }
        let made = `${name}@${whose}`;
        for (let n = 2; taken.has(made); n += 1)
            made = `${name}@${whose}-${n}`;
        taken.add(made);
        return made;
    };
    return [
        ...named(raw.daemons).flatMap(([name, job]) => describe(host, rev, name, "daemon", job, job.user)),
        ...agents.flatMap(([name, whose, job, runsAs]) => describe(host, rev, unique(name, whose), "agent", job, runsAs)),
    ].sort(facts_1.compareFacts);
}
exports.launchdRule = {
    name: "launchd",
    platform: "darwin",
    reads: { root: "config", attr: "", apply: APPLY },
    derive,
};
//# sourceMappingURL=launchd.js.map