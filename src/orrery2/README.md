# orrery2

Answers questions about the fleet a Nix flake describes, for a person or an
agent, without either needing to know the Nix. It evaluates the flake; it
never parses `.nix` text, never builds, and never changes anything.

This is the rebuild of [orrery](../orrery/README.md) around one idea, argued in
[the design](../../docs/specs/2026-12-19-orrery-facts-design.md): every
statement about the fleet is a **fact with a source**. It takes the name
`orrery` when the map is drawn from it and the first one retires.

```
orrery2 doctor   <flake>     check the things most likely to be wrong
orrery2 snapshot <flake>     evaluate, and keep the facts for that revision
orrery2 stops <unit>         what goes down with it
orrery2 needs <unit>         what it cannot run without
orrery2 where <thing>        the module that declares it
orrery2 show  <thing>        every fact about it
```

Queries take `--flake <ref>` (default `.`), `--rev <rev>`, `--fresh` to
evaluate first, `--because` to print the facts an answer stands on, and
`--json` for the same answer as data. `<flake>` is the directory that holds
`flake.nix`, which is not always the repository root.

## Running it

```
pnpm --filter @made-i-t/orrery2 build
node src/orrery2/src/core/dist/cli/cli.js snapshot ~/path/to/flake
node src/orrery2/src/core/dist/cli/cli.js stops vik/hippocampus-schema --flake ~/path/to/flake
```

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

The acceptance check is a real incident. On 2026-12-19 a deploy stopped
`hippocampus-schema` and took a job down 36 minutes into its run. At the
commit before the fix, `stops vik/hippocampus-schema` lists that job,
through `side-quests-schema`. At the commit after, it lists it among the
units that keep running.

## Not yet

The map, health and notes, comparing two revisions, darwin rules, vhosts and
ports. See the design's milestones.

## Dependencies

None at runtime. **Shallow.**
