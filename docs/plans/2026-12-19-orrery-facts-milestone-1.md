# orrery on facts, milestone 1: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A CLI that snapshots a flake's fleet as facts and answers `stops`, `needs`, `where` and `show` on the real fleet.

**Architecture:** One package, `@made-i-t/orrery2`, at `src/orrery2/src/core`, with a folder per concern: `facts`, `rules`, `extract`, `store`, `query`, `cli`. Rules are pure and registered; the extractor runs each rule's projection through `nix eval`; a snapshot is JSON lines keyed by flake revision; queries are pure functions returning `{ rows, because }`.

**Tech stack:** TypeScript, Node, vitest, tsc to CommonJS, the same as the current orrery packages. `zod` for the snapshot schema. No other runtime dependency.

**Spec:** `docs/specs/2026-12-19-orrery-facts-design.md`

## Global constraints

- Read-only: no code path writes inside the inspected flake. `nix eval` always carries `--read-only --no-write-lock-file`.
- A snapshot never holds a store hash, a home path with a username, or the value of a secret-shaped key.
- Every predicate a rule emits is in the registry. Emitting another fails a test.
- Output order is deterministic: facts are sorted before they are written.
- No absolute paths in committed files. Tests first, each watched failing.
- One package where the spec drew seven: the repository's ADR makes a capability a subpath until it needs its own dependency or consumers. Folders keep the seven seams.

## Review focus

1. A unit name with characters ids must survive: `systemd-fsck@`, `foo\x2dbar`, a name with a slash-like escape. `stops` must not conflate two units.
2. A dependency cycle (`a requires b`, `b requires a`). Every walk must end.
3. A dependency on a unit that does not exist on the host (`requires = ["gone.service"]`). It is a fact about a subject with no `is`; queries must say so and not crash.
4. A projection that fails for one host. The other hosts' facts are still written and the failure is a `skipped` fact.
5. A secret-shaped environment key or an `ExecStart` naming `/run/secrets/x`. The value is redacted and the key survives.

---

### Task 1: facts

**Files:** Create `src/orrery2/src/core/{package.json,tsconfig.json,vitest.config.ts}`, `src/facts/{fact.ts,ids.ts,predicates.ts,sanitize.ts,index.ts}` and a `.test.ts` beside each.

**Produces:**

```ts
type Id = string; // "<kind>:<host>/<name>" or "<kind>:<name>" for host, module
type Value = string | number | boolean | null;
type Source =
  | { kind: "declared"; rev: string }
  | { kind: "inferred"; rev: string; rule: string; evidence: string }
  | { kind: "observed"; by: string; at: string }
  | { kind: "noted"; by: string; at: string };
type Fact = { subject: Id; predicate: Predicate; object: Id | Value; source: Source };

unitId(host: string, unit: string): Id;      // unit keeps its suffix: "vik/caddy.service"
hostId(name: string): Id; moduleId(repoPath: string): Id;
parseId(id: Id): { kind: string; host: string | null; name: string };
PREDICATES: Record<Predicate, { object: "id" | "value"; relation: boolean }>;
checkFact(fact: Fact): string | null;         // null when valid, else what is wrong
sanitizeFact(fact: Fact): Fact;               // scrub, redact; pure
factKey(fact: Fact): string;                  // identity for sort and diff, ignores source.at
```

- [ ] Tests: ids round-trip through `parseId` for `systemd-fsck@.service`, `a\x2db.service` and a module path with slashes; `checkFact` refuses an unknown predicate, a value where an id is owed, and an id where a value is owed; `sanitizeFact` redacts the object of `exec` naming `/run/secrets/x`, scrubs a store hash and a home path, and leaves a plain value alone (the old `sanitize.leaks.test.ts` cases carried over).
- [ ] Implement. `sanitize.ts` carries over `scrubText`, `toRepoPath`, `isSecretName` and the patterns from `src/orrery/src/model/src/sanitize.ts`.
- [ ] `pnpm --filter @made-i-t/orrery2 test`, expected: pass. Commit.

### Task 2: rules and the registry

**Files:** `src/rules/{rule.ts,registry.ts,units.ts,provenance.ts}` and tests, with recorded projections under `src/rules/fixtures/`.

**Produces:**

```ts
type Projection = { attr: string; apply: string };   // attr is relative to the host's config root
type Rule<Raw> = {
  name: string; platform: "nixos" | "darwin";
  reads: Projection; root: "config" | "options";
  derive(host: string, raw: Raw, rev: string): Fact[];
};
RULES: Rule<unknown>[];                               // every registered rule
```

- `units`: reads `config.systemd` once. For every service, timer, target and socket it emits `is`, `on`, `description`, and for services `exec`, `runs-as`, `lifecycle`, `restart-if-changed`, `stop-if-changed`, `reload-if-changed`, `fingerprint`. Relations `requires`, `wants`, `binds-to`, `part-of`, `after` point at `unitId(host, <name with suffix>)`, whatever its kind and whether or not it exists. `wantedBy` and `requiredBy` are emitted as the reverse relation on the other unit. A timer emits `schedule` and `starts` (its `Unit`, default the same stem with `.service`).
- `provenance`: reads `options.systemd.services` and `options.systemd.timers` with the `definitionsWithLocations` projection; emits `declared-in` to `moduleId(toRepoPath(file))`, and `is module` for each module.

- [ ] Tests on a recorded projection: a unit with `requires` and `wants` emits both and they differ; `requiredBy` on A naming B emits `B requires A`; a target is a subject; a unit with no `ExecStart` is still a subject, with no `exec` fact; a timer emits `schedule` and `starts`; every fact from every rule passes `checkFact` (the registry contract test); output is the same for shuffled input.
- [ ] Implement. Record the real projections from the fleet into `fixtures/` after sanitizing them by hand check.
- [ ] Tests pass. Commit.

### Task 3: extract and store

**Files:** `src/extract/{nix.ts,discover.ts,extract.ts}`, `src/store/store.ts`, tests.

**Produces:**

```ts
type Snapshot = { rev: string; dirty: boolean; flake: string; at: string; facts: Fact[] };
extract(flakeRef: string, deps?: { evaluate; metadata; now }): Promise<Snapshot>;
saveSnapshot(dir: string, snapshot: Snapshot): Promise<string>;   // returns the file path
loadSnapshot(dir: string, rev?: string): Promise<Snapshot | null>; // newest when rev is omitted
stateDir(env: NodeJS.ProcessEnv, flakeRef: string): string;        // under XDG_STATE_HOME or ~/.local/state
```

- `nix.ts` and `discover.ts` carry over from the current orrery, with `flakeMetadata` also returning `revision`, `dirtyRevision` and `locked.narHash`. A dirty tree's `rev` is `dirty-<first 16 of narHash, base32 stripped>`.
- A rule that throws, or a projection that fails, becomes one `skipped` fact on `host:<name>` naming the rule and the error kind; the run goes on.

- [ ] Tests with an injected evaluator: two hosts, one whose projection fails, yields the other's facts and one `skipped`; facts come out sorted and sanitized; `saveSnapshot` then `loadSnapshot` round-trips; newest-by-`at` wins with no rev; `stateDir` never returns a path inside the flake.
- [ ] Implement. Tests pass. Commit.

### Task 4: query

**Files:** `src/query/{view.ts,stops.ts,where.ts,show.ts}`, tests on hand-written fact sets.

**Produces:**

```ts
type Answer<Row> = { rows: Row[]; because: Fact[]; notes: string[] };
view(facts: Fact[]): View;                         // indexes by subject and by object
resolve(view: View, name: string): Id[];           // "vik/caddy", "caddy.service", a full id
stops(view: View, unit: Id): Answer<{ unit: Id; via: Predicate; through: Id }>;
needs(view: View, unit: Id): Answer<{ unit: Id; via: Predicate; through: Id }>;
where(view: View, thing: Id): Answer<{ module: Id; alsoDeclares: Id[] }>;
show(view: View, thing: Id): Answer<{ predicate: Predicate; object: Id | Value; source: Source["kind"] }>;
```

`stops` walks, from the stopped unit, every unit X with `X requires|binds-to|part-of` it, transitively. `wants` and `after` are never followed and are reported in `notes` as a count.

- [ ] Tests: the chain A requires B requires C gives `stops(C) = [B, A]` with `through`; a `wants` link is not followed and is counted in `notes`; a cycle ends; a requirement on a unit with no `is` is reported in `notes`; `because` holds exactly the facts the walk used; `resolve` finds one unit by short name and returns several when it is ambiguous across hosts.
- [ ] Implement. Tests pass. Commit.

### Task 5: cli and doctor

**Files:** `src/cli/{cli.ts,render.ts,doctor.ts}`, tests.

`orrery2 snapshot <flake>`, `orrery2 stops|needs|where|show <thing> [--flake <ref>] [--rev <rev>] [--json] [--because] [--fresh]`, `orrery2 doctor <flake>`. A query with no snapshot for the flake says so and names the `snapshot` command. An ambiguous name lists the candidates and exits 2. `--json` prints the `Answer` whole.

- [ ] Tests: argument parsing; text rendering of a `stops` answer; `--json` is the same answer; the no-snapshot and ambiguous-name messages and exit codes; doctor's checks in order with an injected environment.
- [ ] Implement. Tests pass. Commit.

### Task 6: the real fleet

- [ ] Run `orrery2 snapshot` on box.provisioning at `a94a7c0^` and at `a94a7c0` (PR 599).
- [ ] Expected: `stops vik/hippocampus-schema` includes `side-quest-caretaker.service` before and not after; `where vik/side-quest-caretaker` names `nix/nixos/side-quest-caretaker.nix`.
- [ ] Grep both snapshots for `/nix/store/[a-z0-9]{32}`, `/Users/`, `/home/`: expected none.
- [ ] Record timings and fact counts in the README. Commit.
