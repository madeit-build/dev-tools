import {
  compareFacts,
  hostId,
  unitId,
  type Fact,
  type Id,
  type Predicate,
  type Value,
} from "../facts";
import type { Rule } from "./rule";

// What a map needs from one launchd job, each field decided inside Nix. The
// program is the first argument and nothing after it, and a keep-alive
// condition set is only "kept alive": arguments, watched paths and condition
// keys are free-form text and never leave the evaluation.
export interface RawJob {
  enable: boolean;
  program: string | null;
  keepAlive: boolean;
  runAtLoad: boolean | null;
  interval: number | null;
  calendar: boolean;
  watchPaths: number;
  user: string | null;
  fingerprint: string | null;
}

export interface RawDarwin {
  daemons: Record<string, RawJob>;
  agents: Record<string, RawJob>;
  user: Record<string, RawJob>;
  // By user, then by agent. Null when the config has no home-manager, which
  // is a Mac set up another way and not a gap.
  home: Record<string, Record<string, RawJob>> | null;
}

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

function startedBy(job: RawJob): string {
  const starts = [
    job.interval ? `every ${job.interval}s` : null,
    job.watchPaths > 0 ? `${job.watchPaths} watched paths` : null,
    job.calendar ? "on a calendar" : null,
    job.runAtLoad ? "at load" : null,
  ].filter((start): start is string => start !== null);
  return starts.length > 0 ? starts.join(", ") : "on demand";
}

function describe(
  host: string,
  rev: string,
  name: string,
  kind: "agent" | "daemon",
  job: RawJob,
  runsAs: string | null,
): Fact[] {
  const source = { kind: "declared", rev } as const;
  const id = unitId(host, `${name}.${kind}`);
  const facts: Fact[] = [];
  const say = (predicate: Predicate, object: Id | Value): void => {
    facts.push({ subject: id, predicate, object, source });
  };
  if (!job.enable) {
    say("skipped", "agent disabled");
    return facts;
  }
  say("is", kind);
  say("on", hostId(host));
  if (job.program) say("exec", job.program);
  // launchd has no oneshot type. A job it keeps alive is a running thing;
  // any other is started by something, does its work and exits.
  say("lifecycle", job.keepAlive ? "running" : "oneshot");
  if (!job.keepAlive || job.runAtLoad) say("schedule", startedBy(job));
  if (runsAs) say("runs-as", runsAs);
  if (job.fingerprint) say("fingerprint", job.fingerprint);
  return facts;
}

const named = <T>(jobs: Record<string, T>): [string, T][] =>
  Object.entries(jobs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

type Agent = [name: string, whose: string, job: RawJob, runsAs: string | null];

function derive(host: string, raw: RawDarwin, rev: string): Fact[] {
  const agents: Agent[] = [
    ...named(raw.agents).map(([name, job]): Agent => [
      name,
      "system",
      job,
      job.user,
    ]),
    ...named(raw.user).map(([name, job]): Agent => [
      name,
      "user",
      job,
      job.user,
    ]),
    ...named(raw.home ?? {}).flatMap(([user, jobs]) =>
      named(jobs).map(([name, job]): Agent => [name, user, job, user]),
    ),
  ];
  // The first to declare a name keeps it bare. A later one is named after
  // whose it is, and numbered when that is somebody's name as well. Every
  // declared name is taken before any is made up: ids must not collide.
  const taken = new Set(agents.map(([name]) => name));
  const kept = new Set<string>();
  const unique = (name: string, whose: string): string => {
    if (!kept.has(name)) {
      kept.add(name);
      return name;
    }
    let made = `${name}@${whose}`;
    for (let n = 2; taken.has(made); n += 1) made = `${name}@${whose}-${n}`;
    taken.add(made);
    return made;
  };

  return [
    ...named(raw.daemons).flatMap(([name, job]) =>
      describe(host, rev, name, "daemon", job, job.user),
    ),
    ...agents.flatMap(([name, whose, job, runsAs]) =>
      describe(host, rev, unique(name, whose), "agent", job, runsAs),
    ),
  ].sort(compareFacts);
}

export const launchdRule: Rule<RawDarwin> = {
  name: "launchd",
  platform: "darwin",
  reads: { root: "config", attr: "", apply: APPLY },
  derive,
};
