# Orrery facts, milestone 5: reach

**Goal:** orrery reads a Mac as well as it reads a NixOS host, and an agent can
ask it questions without a shell.

**Spec:** `docs/specs/2026-12-19-orrery-facts-design.md`, milestone 5.

**Order:** darwin rules first (they need nobody's input), then the MCP server,
then typenix-checked projections and the second-flake look, which wait on a
conversation with the owner.

## Global constraints

- A rule is pure and declares one projection. Nothing leaves Nix that a fact
  does not need: a program's path, never its arguments.
- The predicate set stays closed. A new predicate is added in
  `facts/predicates.ts` with a comment saying what it is for.
- Every gap is a fact or a note a query shows. Nothing is dropped silently.
- No claim about what a switch does that was not read from the switch's code.

## Part A: darwin rules

Measured on martinez on 2026-12-20, both projections evaluate in about a
second: `config.launchd` holds two daemons (nix's own), and
`config.home-manager.users.<user>.launchd.agents` holds seven agents.

### Task 1: a host says what platform it is

- `facts/predicates.ts`: add `platform`, an attribute.
- `extract/extract.ts`: every host gets `platform` `nixos` or `darwin`.
- Test (`extract/extract.test.ts`): vik is `nixos`, martinez is `darwin`.

### Task 2: launchd rules

- Create `rules/launchd.ts` with two rules, both `platform: "darwin"`:
  - `launchdRule`, reads `config.launchd`: `daemons`, `agents`, `user.agents`.
  - `homeAgentsRule`, reads `config.home-manager.users`: each user's
    `launchd.agents`. A flake without home-manager gets a `skipped` fact from
    the extractor's own handling, which is the honest answer.
- A daemon is `unit:<host>/<name>.daemon`, `is "daemon"`. An agent is
  `unit:<host>/<name>.agent`, `is "agent"`.
- Facts per unit: `is`, `on`, `exec` (the program's path), `lifecycle`
  (`running` when launchd keeps it alive, `oneshot` otherwise), `schedule`
  (what starts it: `every 900s`, `3 watched paths`, `on a calendar`,
  `at load`, joined with commas), `runs-as`, `fingerprint` (a hash of the
  agent's config, taken inside Nix).
- A disabled home-manager agent gets one `skipped` fact and nothing else.
- Two users with an agent of one name: the second and later are named
  `<name>@<user>.agent`.
- Tests (`rules/launchd.test.ts`): each fact above from a fixture shaped like
  the real answer; `KeepAlive` as `true`, as a condition set, as `false`;
  disabled agent; the name collision; every fact passes `checkFact`.
- Register both in `rules/registry.ts`; the extractor's "no rules for darwin
  yet" branch stays for a platform with none.

### Task 3: views know the new kinds

- `query/compare.ts`: a host whose platform is not `nixos` is noted as not
  compared, "orrery knows what NixOS's switch does, not launchd's". Test in
  `query/compare.darwin.test.ts`.
- `query/map.ts`: an agent or daemon with `lifecycle` `oneshot` counts as a
  job, the same as a oneshot service. Test in `query/map.darwin.test.ts`.
- App: an agent and a daemon draw like a service.

### Task 4: the real fleet

- Take a snapshot of the fleet, confirm martinez has units and no `skipped`
  fact, open the map on martinez, and update the README.

## Part B: an MCP server

A new package, `src/orrery2/src/mcp`, so the core keeps no runtime
dependencies. It uses `@modelcontextprotocol/sdk`, the protocol's official
TypeScript SDK, at the version the repository already locks, and `zod` for
tool inputs. We own none of the protocol.

- Each tool is one command of the CLI, run with a world whose output is a
  buffer. One implementation of every answer, two ways in.
- Tools: `stops`, `needs`, `where`, `show`, `why_red`, `dark`, `diff`. No
  `snapshot`, `export` or `note`: those evaluate a flake or write a file.
- **Identity:** the person who started the process. **Authn:** none to do;
  stdio has no other caller. **Authz:** read-only, one flake fixed at start,
  and no input can become a flag (no leading dash, no whitespace).
- One structured log line per call: tool, exit code, duration.
- Tests speak the real protocol over the SDK's in-memory transport.

## Part C: typenix and a second flake

Waits on the owner's view of what typenix should check.

## Review focus

1. A Mac with no home-manager: the launchd rule still gives its daemons.
2. An agent with neither `Program` nor `ProgramArguments`: no `exec` fact,
   still drawn.
3. An agent's arguments never reach a fact, in any field.
4. A snapshot from before `platform` existed: compare must not call its
   NixOS hosts "not NixOS".
5. The deploy lens on a Mac reads "not compared", never "not touched".
