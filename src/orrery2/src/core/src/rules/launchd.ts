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

// What a map needs from one launchd job. The program is the first argument
// and nothing after it, chosen inside Nix: arguments are free-form text and
// never leave the evaluation.
export interface RawJob {
  enable: boolean;
  program: string | null;
  // A bool, null, or launchd's set of conditions. Any set means launchd
  // starts the job again when it exits.
  keepAlive: boolean | Record<string, unknown> | null;
  runAtLoad: boolean | null;
  interval: number | null;
  calendar: boolean;
  watchPaths: number;
  user: string | null;
  fingerprint: string | null;
}

export interface RawLaunchd {
  daemons: Record<string, RawJob>;
  agents: Record<string, RawJob>;
  user: Record<string, RawJob>;
}

// Every launchd option exists with the value null when unset, so `or` alone
// never fires: each read checks for null as well.
const JOB = `job = enable: c: let
    nn = x: d: if x == null then d else x;
    arguments = nn (c.ProgramArguments or null) [];
  in {
    inherit enable;
    program = if (c.Program or null) != null then c.Program
      else if arguments == [] then null else builtins.head arguments;
    keepAlive = c.KeepAlive or null;
    runAtLoad = c.RunAtLoad or null;
    interval = c.StartInterval or null;
    calendar = (c.StartCalendarInterval or null) != null;
    watchPaths = builtins.length (nn (c.WatchPaths or null) []);
    user = c.UserName or null;
    fingerprint = builtins.hashString "sha256" (builtins.toJSON c);
  };`;

const LAUNCHD_APPLY = `l: let
  ${JOB}
  jobs = builtins.mapAttrs (n: v: job true v.serviceConfig);
in { daemons = jobs l.daemons; agents = jobs l.agents; user = jobs l.user.agents; }`;

const HOME_APPLY = `users: let
  ${JOB}
in builtins.mapAttrs (name: user:
  builtins.mapAttrs (n: v: job v.enable v.config) user.launchd.agents) users`;

const keptAlive = (keepAlive: RawJob["keepAlive"]): boolean =>
  keepAlive === true || (typeof keepAlive === "object" && keepAlive !== null);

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
  say("lifecycle", keptAlive(job.keepAlive) ? "running" : "oneshot");
  if (!keptAlive(job.keepAlive) || job.runAtLoad)
    say("schedule", startedBy(job));
  if (runsAs) say("runs-as", runsAs);
  if (job.fingerprint) say("fingerprint", job.fingerprint);
  return facts;
}

const named = <T>(jobs: Record<string, T>): [string, T][] =>
  Object.entries(jobs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

function deriveLaunchd(host: string, raw: RawLaunchd, rev: string): Fact[] {
  return [
    ...named(raw.daemons).flatMap(([name, job]) =>
      describe(host, rev, name, "daemon", job, job.user),
    ),
    ...named({ ...raw.agents, ...raw.user }).flatMap(([name, job]) =>
      describe(host, rev, name, "agent", job, job.user),
    ),
  ].sort(compareFacts);
}

function deriveHome(
  host: string,
  raw: Record<string, Record<string, RawJob>>,
  rev: string,
): Fact[] {
  const taken = new Set<string>();
  const facts: Fact[] = [];
  for (const [user, jobs] of named(raw)) {
    for (const [name, job] of named(jobs)) {
      // The first user to declare a name keeps it bare; ids must not collide.
      const unique = taken.has(name) ? `${name}@${user}` : name;
      taken.add(name);
      facts.push(...describe(host, rev, unique, "agent", job, user));
    }
  }
  return facts.sort(compareFacts);
}

export const launchdRule: Rule<RawLaunchd> = {
  name: "launchd",
  platform: "darwin",
  reads: { root: "config", attr: "launchd", apply: LAUNCHD_APPLY },
  derive: deriveLaunchd,
};

export const homeAgentsRule: Rule<Record<string, Record<string, RawJob>>> = {
  name: "home-agents",
  platform: "darwin",
  reads: { root: "config", attr: "home-manager.users", apply: HOME_APPLY },
  derive: deriveHome,
};
