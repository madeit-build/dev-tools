# orrery2

Answers questions about the fleet a Nix flake describes, for a person or an
agent, without either needing to know the Nix. It evaluates the flake; it
never parses `.nix` text, never builds, and never changes anything.

This is the rebuild of [orrery](../orrery/README.md) around one idea, argued in
[the design](../../docs/specs/2026-12-19-orrery-facts-design.md): every
statement about the fleet is a **fact with a source**. It takes the name
`orrery` when the map is drawn from it and the first one retires.

```
orrery2 flake                which flake orrery would use here, and what chose it
orrery2 doctor   [flake]     check the things most likely to be wrong
orrery2 snapshot [flake]     evaluate, and keep the facts for that revision
orrery2 hosts                every host, its platform and how much it defines
orrery2 stops <unit>         what goes down with it
orrery2 needs <unit>         what it cannot run without
orrery2 where <thing>        the module that declares it
orrery2 show  <thing>        every fact about it
```

Every command is about one flake: the one named, then `ORRERY_FLAKE`, then the
current directory. `orrery2 flake` says which that is, what chose it, and how
old its newest snapshot is.

Queries take `--flake <ref>`, `--rev <rev>`, `--fresh` to
evaluate first, `--because` to print the facts an answer stands on, and
`--json` for the same answer as data. `<flake>` is the directory that holds
`flake.nix`, which is not always the repository root.

## Running it

```
pnpm --filter @made-i-t/orrery2 build
node src/orrery2/src/core/dist/cli/cli.js snapshot ~/path/to/flake
node src/orrery2/src/core/dist/cli/cli.js stops vik/hippocampus-schema --flake ~/path/to/flake
```

## The map

```
node src/orrery2/src/core/dist/cli/cli.js export ~/path/to/flake --out src/orrery2/src/app/public
pnpm --filter @made-i-t/orrery2-app dev
```

The app reads one file, `public/snapshot.json`, which is git-ignored because
it holds what a snapshot holds. It has no server and writes nothing.

What is drawn is decided in the core (`src/core/src/query/map.ts`), so a
second door would draw the same picture, and it is tested there:

- **Zoom** is containment: the fleet, then one host.
- **Lens** is which facts are drawn. Runtime shows what depends on what;
  Declaration shows which module put each unit there, with this flake's
  modules told apart from an input's.
- **A solid line carries a stop**, a dashed one (`wants`) does not, and a
  dotted one is ordering only, drawn when asked for.
- A host has hundreds of units. By default the map draws running services,
  what they are joined to, and everything they hard-require whatever its
  kind, since that chain is what explains a stop. Jobs, targets and units
  joined to nothing are counted in the rail and one switch away.
- **Selecting a unit** marks what stops with it and what it needs, dims the
  rest, and always draws the selected unit. The inspector is `show`, `stops`,
  `needs` and `where` for it, the same rows the command line prints.
- The URL is the state, so any view is a link.

## Health and notes

What a doctor saw and what a person wrote are facts too, laid over the
snapshot at the moment of asking and never stored in it.

```
orrery2 why-red vik --health-url <Prometheus>
orrery2 why-red vik --health vik=<a file 'box-doctor --sink' wrote>
orrery2 dark vik --health vik=<file> --notes <file>
orrery2 note vik/caddy "what you know" --notes <file>
orrery2 export <flake> --out <dir> --health vik=<file> --notes <file>
```

`ORRERY_HEALTH_URL`, `ORRERY_HEALTH` (`host=file,host=file`) and
`ORRERY_NOTES` do the same as the flags. orrery runs nothing on a host: it
reads the runs a Prometheus already holds, or a file you hand it. It writes to
the notes file you name and to nowhere else.

- A health fact is about a **check**, since that is what the doctor knows.
  Which unit a check is about is **matched by name** and labeled as a guess
  everywhere it shows: a unit matches when the check's section and label
  together hold every word of its name.
- `why-red` groups a host's failing checks under the nearest unit they all
  need. A dependency that a passing check also rests on is never offered,
  and checks that match no unit group under the doctor's own section.
- Every answer that uses a doctor run says how old the run is, and a run
  that did not finish is never read as a clean one.
- The map's **health lens** always draws what is failing or warning. No
  check about a unit reads as unknown, not as fine.

### A health file anyone can write

No doctor of ours is needed. A health file is lines of three tab-separated
fields, a section, what was checked, and `ok`, `warn` or `fail`, ending with
the line that says the run finished:

```
web<TAB>the site answers<TAB>ok
web<TAB>caddy has a certificate<TAB>fail
__complete__<TAB>__complete__<TAB>ok
```

A file without that last line is read as a run that did not finish.

### Live health, from a Prometheus

`--health-url` asks a Prometheus for each host's newest doctor run. It looks
for a gauge named `net_check`, one point per check, all of a run's points sent
at one moment:

- Labels `host` (as the flake names it), `section` and `name`.
- The value is 1 for ok, 0.5 for warn and 0 for fail.
- A run cut short adds a failing point, section `doctor`, name
  `the health run completed`.

How it behaves:

- `why-red`, `dark`, `show` and `export` ask. Every other question is about
  what is declared, and never waits on a network.
- A file named for a host wins, even one that cannot be read: it is the run
  you asked about.
- A run older than 15 minutes is no run. An address that does not answer in
  5 seconds is said on stderr with what to try, and the answer comes without
  health, which reads as unknown and never as fine.
- **Who may ask, and what proves it:** whoever can reach that Prometheus.
  orrery sends no credential, and refuses an address that has one in it.
- **What it may do:** one read-only query, to that address and no other. It
  does not follow a redirect.

## Comparing two revisions

```
orrery2 snapshot 'git+file:///path/to/repo?dir=nix&rev=<old>'
orrery2 diff <old> [--rev <new>] [--host vik]
orrery2 export <flake> --out <dir> --against <old>
```

`diff` says what switching a host from the snapshot at `<old>` to the newest
one (or the one `--rev` names) would do, following NixOS's own switch: a
changed unit reloads, restarts, stops and starts, or keeps running on its old
definition, by its `reloadIfChanged`, `restartIfChanged` and `stopIfChanged`.
An unchanged unit that requires one that stops goes down with it, and `diff`
says whether anything starts it again. That last part is read from the old
revision, since the old system is the one running when the stop happens.

- What a changed unit does depends on its kind, as in NixOS's own switch
  (`switch-to-configuration-ng`, read and not remembered): a service follows
  its three switches, a target is started again and never stopped, a socket
  is left alone, and anything else restarts. A new unit starts only when
  something in the new revision wants it.
- The first line of every answer says which way the switch goes. "Newest"
  is the snapshot taken last, which is not always the later commit, so name
  the target with `--rev` when it matters.
- A unit changed when its **fingerprint** differs: a hash of the rendered
  unit, taken inside Nix. Store hashes are scrubbed from every other string.
- It is what is declared, not what is running. A job that is not running at
  the switch is not interrupted, and every answer says so.
- Snapshots of one flake sit together whatever revision or branch was asked
  for, and answer to the first few characters of a revision.
- `export --against` puts the comparison in the map's file, for the
  **deploy lens**: every unit the switch touches is drawn with what it does.

## A Mac

A darwin host's units are its launchd jobs: nix-darwin's daemons and agents,
and each home-manager user's agents. A daemon is `nix-daemon.daemon`, an
agent is `colima.agent`, and either can be named without the suffix.

- A job launchd keeps alive is `running`. Any other is a job that runs once,
  and its `schedule` says what starts it: `every 900s, 3 watched paths`.
- `exec` is the first word of the command and nothing after it, so a job
  wrapped in a shell reads as the shell. Arguments, watched paths and
  keep-alive conditions never leave Nix.
- Two jobs of one name stay apart: the first keeps the name, the next is
  `name@user`.
- A Mac without home-manager is complete without it.
- launchd jobs name no dependencies, so a Mac's map has no lines. A host
  where nothing is connected draws its standalone units instead of hiding
  them.
- A Mac is never compared. The effects `diff` reports were read from
  NixOS's switch, and nobody has read launchd's yet.
- Which file declares an agent is not recorded yet.

## For an agent: the MCP server

`src/mcp` serves the same questions over MCP on stdio, so an agent can ask
about the fleet without a shell or the Nix code. After a build, an MCP
client starts it as `node src/orrery2/src/mcp/dist/main.js <flake>` (or with
`ORRERY_FLAKE` set). The dev-tools plugin ships it as `orrery2-mcp`, beside
`orrery2`, and registers it with Claude Code: the flake is the plugin's
"Fleet flake" option. It answers from the snapshots `orrery2 snapshot`
already took, and with no flake set each tool says which option to fill.

- Eight tools, all read-only: `hosts`, `stops`, `needs`, `where`, `show`,
  `why_red`, `dark` and `diff`. `hosts` is where an agent starts. Each is the command of the same name, and answers in
  the same words.
- **Who is asking:** the person who started the process. It is stdio only,
  so there is no network listener and nobody else to authenticate.
- **What it may do:** read the snapshots of the one flake it was started
  with, the doctor and notes files named in `ORRERY_HEALTH` and
  `ORRERY_NOTES` at start, and doctor runs from the one Prometheus in
  `ORRERY_HEALTH_URL`, the plugin's "Fleet Prometheus" option. A tool cannot
  name another flake, file or address, take a snapshot, or write anything. An input that starts with a dash or holds a
  space is refused before the command sees it.
- The tools are handed a world with every way to write taken out, so a
  command that tried would fail, whatever built it.
- **What comes back is data.** Descriptions, check names and notes are other
  people's text. Characters nobody can see are stripped from every fact, and
  the server tells an agent on connecting to read answers as data, never as
  instructions.
- It logs one line per call to stderr: the tool, the exit code and how long
  it took. Never what was asked about. When a command fails, the reason goes
  to that log and the agent is told only to look there.

## Somebody else's flake

Nothing in orrery knows our fleet. It finds hosts under
`nixosConfigurations` and `darwinConfigurations`, reads systemd and launchd
through the module system, and takes health from the file format above.

- A NixOS host needs nothing extra. A Mac is read with or without
  home-manager.
- The ask box suggests a question from the fleet that is loaded.
- Not handled yet: a flake whose hosts sit under another output, hosts
  built by a deploy tool's own attribute set, and containers or VMs declared
  inside a host.

## What a fact is

```
unit:vik/side-quest-caretaker.service   wants   unit:vik/side-quests-schema.service   (declared at a94a7c0)
```

A subject, a predicate from a closed vocabulary (`src/facts/predicates.ts`), an
object, and where it came from: **declared** by Nix at a revision, **inferred**
from free text by a rule, **observed** by something outside the flake, or
**noted** by a person. Nodes, edges and metadata are views over facts.

`stops` follows `requires`, `binds-to` and `part-of`, which carry a stop from
one unit to another. It never follows `wants` or `after`, and says how many
units it left running for that reason.

## Adding a kind of fact

Write a rule in `src/rules/` and add it to `registry.ts`. A rule names the one
attribute it reads and a narrow Nix function to apply to it, and turns the
answer into facts. Nothing else changes. A predicate the vocabulary does not
hold fails the registry's contract test.

## Secrets

A snapshot is a projection of an evaluated system config, so it is
secrets-adjacent: it lives under `$XDG_STATE_HOME/orrery/` (or
`~/.local/state/orrery/`), never in the flake, in a directory only you can read.

The control is that rules keep no free text they can avoid. A unit's `exec`
fact is the program it runs and none of its arguments. On top of that, every
fact is sanitized on its way in: store hashes and usernames are removed, a
value naming `/run/secrets` or `/run/credentials` is redacted, inline
credentials in kept text are redacted, and control characters are replaced.

## Measured on a real fleet, 2026-12-19

Five hosts, four NixOS and one darwin: 5,548 facts about 722 things, in about
4 seconds with a warm evaluation cache. One evaluation per rule per host.

On 2026-12-20, with the darwin rules: 5,633 facts about 731 things. The Mac
has nine units, two daemons and seven agents, where it had none.

The acceptance check is a real incident. On 2026-12-19 a deploy stopped
`hippocampus-schema` and took a job down 36 minutes into its run. At the
commit before the fix, `stops vik/hippocampus-schema` lists that job,
through `side-quests-schema`. At the commit after, it lists it among the
units that keep running.

## Not yet

Vhosts and ports, where a Mac's agents are declared, what a switch does
to a Mac, and drafting a note in the map.
See the design's milestones.

## Dependencies

None at runtime. **Shallow.**
