# orrery, rebuilt on facts: design

**Status:** Proposed
**Date:** 2026-12-19
**Supersedes, once built:** [2026-08-21 orrery design](2026-08-21-orrery-design.md). That design's two core bets stand and are carried over: evaluate instead of parse, and never present a guess as a fact.

## Goal

One place either of us goes to understand the fleet a Nix flake describes: a
rich, navigable map for a person, and a command line an agent can question
without knowing the Nix codebase. Both read the same thing, so every fact
added serves both.

## Why now, and why greenfield

The current orrery works. Run against the fleet on 2026-12-19 it produced 379
nodes and 602 edges in 29 seconds, on a laptop, with no build. Three things it
cannot grow into without changing its centre:

- **Relationships are thin.** 153 of 155 dependency edges come from `after=`,
  which is ordering. It cannot tell `requires` from `wants`. That distinction
  was the whole of a real incident that day: a deploy stopped
  `hippocampus-schema`, and a `Requires=` chain carried the stop to a job 36
  minutes into its run.
- **Rules are hand-wired.** `pipeline.ts` calls each rule by name, per host.
  The provenance rule lists `systemd.services` as tracked and the pipeline
  never evaluates it, so 0 of 250 services say which module defines them.
- **The graph is one file with one moment in it.** Health, human notes, what
  is running now, and "what would this change do" are facts with other
  sources and other ages. There is nowhere honest to put them.

The owner handed this over as a greenfield, with latitude on architecture.

## Goals

1. A person can browse everything the fleet runs, its relationships, its
   metadata and where it is declared, and drill from fleet to host to unit.
2. An agent can ask a question and get a short answer that names its evidence.
3. Declared, inferred, observed and human-written facts coexist and never
   blur. Each says where it came from and how old it is.
4. Two evaluations can be compared as effects: what would restart, what would
   stop, what is unchanged.
5. A new kind of fact is added by writing one rule, without editing a pipeline.
6. Useful to someone else's flake: nothing in the core knows this fleet.

## Non-goals

- Deploying, restarting or changing anything. It is read-only, always.
- Replacing the doctor, Prometheus or Grafana. It reads what they say.
- Parsing `.nix` source. It evaluates.

## Anti-goals

Things that would make it a failure even if it works:

- A pretty map that is quietly stale. An observed fact with no age is a lie.
- A diagram that shows a guess with the same line as a fact.
- A tool that needs the fleet to be up, or a network, to show what is declared.
- An answer nobody can check. "Because" must always be available.

## Approaches considered

**A. Extend the current graph.** Add edge kinds, wire provenance, bolt health
onto nodes as attributes. Cheapest today. It keeps one file with one moment in
it, so every later layer is another special case, and comparing two
evaluations means diffing two JSON documents by hand.

**B. Facts with sources (chosen).** The unit of storage is a small statement
with a source. Nodes, edges and metadata are views computed from facts. Layers,
provenance, the not-drawn ledger and comparison all become the same operation
on the same shape.

**C. A real graph or Datalog database** (Cozo, a Datalog engine, SQLite with
recursive queries). Powerful queries for free. Disqualified for now: the fleet
is a few thousand facts, every query we have listed is a short walk a pure
function does in microseconds, and a database adds an install step and a
second language of queries to a tool whose promise is "point it at a flake".
The fact shape in B is what such a store would hold, so C stays open as a
later backing if queries ever outgrow functions.

The owner chose B by handing over the architecture; this section records why.

## The central idea

```ts
type Fact = {
  subject: Id;          // "unit:vik/side-quest-caretaker"
  predicate: Predicate; // "wants"
  object: Id | Value;   // "unit:vik/side-quests-schema"
  source: Source;
};

type Source =
  | { kind: "declared"; rev: string; at: string; where?: Location } // Nix said so
  | { kind: "inferred"; rev: string; rule: string; evidence: string } // read from free text
  | { kind: "observed"; by: string; at: string }                    // a doctor row, a journal
  | { kind: "noted";    by: string; at: string };                   // a person wrote it
```

Everything else is derived:

- A **node** is a subject with an `is` fact. An **edge** is a fact whose object
  is an id. **Metadata** is a fact whose object is a value.
- **Provenance** is `where` on a declared fact, plus `declared-in` facts.
- The **not-drawn ledger** is facts too: `unit:box/dbus skipped "no ExecStart"`.
- A **layer** is the set of facts with one source kind. Health is the observed
  facts, notes are the noted ones. Nothing is special-cased.
- A **comparison** of two revisions is the declared facts of one minus the
  declared facts of the other.
- An **answer** carries the facts it used.

Solid and dashed on the map are no longer a field someone remembered to set.
They are the source kind.

### Predicates are a closed, typed vocabulary

Predicates are declared in one registry, each with the subject kind, the
object kind, and whether it is a relation or an attribute. A rule that emits
an unregistered predicate fails its test. This is what keeps a fact store from
becoming a junk drawer, and it is the seam where typenix fits (see below).

First vocabulary, enough for the first milestones:

| Predicate | From | Meaning |
|---|---|---|
| `is` | every rule | the subject's kind: host, unit, timer, vhost, port, datastore, module, identity |
| `on` | units | which host |
| `requires`, `wants`, `binds-to`, `part-of` | systemd | dependency, by strength |
| `after` | systemd | ordering only |
| `started-by` | timers, sockets | what triggers a unit |
| `schedule` | timers | `OnCalendar` text |
| `runs-as`, `exec`, `lifecycle`, `description` | systemd | unit metadata |
| `declared-in` | definitionsWithLocations | module file and line |
| `proxies-to`, `listens-on` | caddy, ports | as today |
| `skipped` | every rule | why a candidate has no node |
| `health` | doctor (observed) | ok, warn or fail, with the check's label |
| `note` | a person (noted) | free text |

## Components

```
 flake@rev ─▶ extract ─▶ snapshot (declared + inferred facts, by rev)
                              │
 doctor sink ─▶ observer ─┐   │
 notes file ──▶ observer ─┼─▶ view = snapshot + layers
                          │        │
                          │   query core (pure functions) ─▶ Answer { rows, because }
                          │        │           │          │
                          │       CLI         app       MCP (later)
```

Seven small packages under `src/orrery2/src/` (renamed to `orrery` when the
old one retires), following the repository's shared-package anatomy:

1. **facts**: the `Fact` and `Source` types, ids, the predicate registry, the
   sanitizer. No dependencies. The contract.
2. **rules**: one file per rule. A rule declares what it reads and derives
   facts from it:

   ```ts
   type Rule<Raw> = {
     name: string;
     platform: "nixos" | "darwin";
     reads: Projection<Raw>;                  // an attribute path and a narrow Nix `apply`
     derive(host: string, raw: Raw): Fact[];  // pure
   };
   ```

   Rules are collected by a registry. Nothing calls a rule by name.
3. **extract**: runs the projections with `nix eval`, hands each result to its
   rule, sanitizes, and writes a snapshot. A rule that fails becomes `skipped`
   facts and the run continues.
4. **store**: snapshots keyed by flake revision, as JSON lines, under the
   user's state directory. Never inside the inspected repository.
5. **observers**: each turns an outside source into observed or noted facts.
   First two: a doctor sink file, and a notes file the app and CLI can write.
6. **query**: pure functions over a view. Every one returns
   `Answer = { rows, because: Fact[] }`.
7. **cli** and **app**: thin. Neither holds logic a second door would need.

### Queries in the first milestones

| Query | Answers |
|---|---|
| `stops <unit>` | what goes down with it, transitively, through `requires`, `binds-to`, `part-of` |
| `needs <unit>` | the same walk the other way |
| `where <thing>` | module file and line, and what else that module declares |
| `show <thing>` | every fact about it, grouped by source |
| `diff <rev>` | declared facts added and removed, rolled up to units that would restart or stop |
| `why-red <host>` | failing health facts grouped by the dependency they share |
| `dark` | units with no gate, no check and no note |

## The map

A view over the query core, not a second implementation. The three concept
screens in the "Orrery concepts" canvas are the direction:

- Zoom is containment: fleet, host, unit, part.
- Lens is which facts are drawn: Runtime, Declaration, Health.
- Solid is declared, dashed is inferred or soft. Observed facts carry their age.
- The inspector is `show`, rendered. The ask box is the CLI, in the app.
- The URL is the state, so any view is a link.

Layout stays layered and deterministic, as the first design argued.

## Where typenix fits

A projection names an option path. The generated `NixosConfig` type is the
type of the evaluated config, so a projection's path and the shape `derive`
receives can be checked against it. A nixpkgs bump that renames an option then
fails the build, where today a rule would quietly emit nothing. This is a
later milestone and needs a measurement first (see Round trips).

## Security

- **Identity:** whoever runs it. There is no service account and no daemon.
- **Authn:** none of its own. It runs `nix eval` as the invoking user, and
  observers read files that user can already read.
- **Authz:** read-only by construction. No package can write to the inspected
  flake, and none shells out to anything but `nix`.
- **Secrets:** a snapshot is a projection of an evaluated system config, so it
  is treated as secrets-adjacent and never committed. The three controls of the
  first design carry over unchanged: projections name their fields, a
  secret-shaped key keeps its key and loses its value, and store hashes and
  usernames are scrubbed from every string, evidence included.
- **The app** is static files. If a local server is added for the ask box, it
  binds to loopback only, and that is collision avoidance and convenience, not
  a security boundary.
- **Notes** are written by a person and may say anything. They are stored
  apart from snapshots and are the only thing here meant to be committed.

## Observability

- Every rule logs `rule.done` with counts, or `rule.failed` with what to try.
- `orrery doctor` checks, in the order they most often break: nix on PATH, the
  flake resolves, hosts are discoverable, one probe evaluation, the newest
  snapshot validates, each observer's source is readable and how old it is.
- `skipped` facts are the answer to "why is X not on my map", with no code
  change. `show` and the app's not-drawn panel both read them.
- Every answer has `--because`, which prints the facts it used.

## Testing

- Rules are pure: each is tested on recorded projections from the real fleet,
  and needs no Nix.
- The predicate registry is tested as a contract: a rule emitting something
  unregistered fails.
- One integration suite runs the extractor against a fixture flake, extended
  so two units require each other, one wants another, and two modules define
  the same option.
- Queries are tested on small hand-written fact sets.
- An acceptance check on the real fleet: at the commit before
  box.provisioning PR 599, `stops vik/hippocampus-schema` must include
  `side-quest-caretaker`; at the commit after, it must not.

## Milestones

Each is useful alone and ends with something that runs on the real fleet.

1. **Facts, rules, store, and a CLI that answers.** Units with real
   dependencies, timers and schedules, provenance for every unit, vhosts and
   ports carried over. `stops`, `needs`, `where`, `show`. The acceptance check
   above passes.
2. **The map.** The app over the query core: zoom, the Runtime and Declaration
   lenses, the inspector, not-drawn.
3. **Layers.** The doctor observer and the Health lens, notes, `why-red`.
4. **Comparison.** `diff`, and the "what would this deploy do" screen.
5. **Reach.** Darwin rules carried over, typenix-checked projections, an MCP
   server, and a look at what a second person's flake needs.

## Round trips to reality

Things this design assumes and has not measured:

1. Whether `definitionsWithLocations` for `systemd.services` evaluates on
   every host. It is listed as tracked today and never run.
2. Whether all of a host's projections can be batched into one `nix eval`.
   Today each is its own process, about 29 seconds for five hosts.
3. How the layered layout holds up with roughly twice the edges.
4. Whether a projection's shape can be checked against `NixosConfig` without
   typenix needing changes.

None needs the owner. 1 and 2 are answered in milestone 1.

## Left to the builder

- Exact id grammar, as long as ids are stable across revisions.
- The snapshot's on-disk layout and how many revisions are kept.
- How text output is formatted, as long as `--json` is the same answer.
- Whether the app keeps React Flow and elkjs or changes, as long as layout
  stays deterministic.

## What happens to the current orrery

It stays on main and keeps working until milestone 2 draws at least what it
draws. Its three parked branches are left alone. Its fixtures, its sanitizer's
leak tests and its captured projections are carried over as test inputs.
