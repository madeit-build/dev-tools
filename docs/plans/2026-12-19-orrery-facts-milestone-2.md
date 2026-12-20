# orrery on facts, milestone 2: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A map of the fleet in the browser, drawn from a snapshot by the same query core the command line uses.

**Architecture:** The picture is decided in the core, not in the app: `mapOf(view, where, options)` returns the nodes, edges and not-drawn reasons for one place in the fleet under one lens. The app (`src/orrery2/src/app`, React, React Flow, elkjs, as the first orrery) lays that out, draws it, and renders `show`, `stops`, `needs` and `where` for whatever is selected. It fetches one `snapshot.json` that `orrery2 export` writes. No server.

**Tech stack:** as milestone 1, plus `react`, `@xyflow/react`, `elkjs` and `vite` in the app package only. The brand's `tokens.css` is vendored, as in the first orrery.

**Spec:** `docs/specs/2026-12-19-orrery-facts-design.md`. The look follows the "Orrery concepts" canvas: a console surface, a region per host, a rail of hosts on the left, an inspector on the right.

## Global constraints

- The app holds no rule about what is drawn or what a relation means. Anything a second door would need lives in the core and is tested there.
- A declared hard dependency is a solid line, a soft one (`wants`) dashed, ordering (`after`) drawn only when asked for. Nothing is told apart by colour alone.
- Layout is layered and deterministic: the same snapshot and view give the same picture.
- The URL is the state. Any view is a link, and back and forward work.
- `snapshot.json` is secrets-adjacent and never committed: it is git-ignored where the app reads it.
- The app imports the core from source, so no build step or stale cache can come between them.

## Review focus

1. A host with several hundred units. The default view must not be a hairball: jobs, targets and units nothing depends on are hidden by default, counted, and one click away.
2. A unit named by another and defined nowhere. It is drawn, marked as undefined, and never silently missing.
3. A snapshot with a skipped rule. The map says the host is incomplete.
4. A link to a unit that is not in this snapshot. The app says so and shows the host.
5. No `snapshot.json` at all. The app says what to run.

---

### Task 1: the picture, in the core

**Files:** `src/core/src/query/map.ts`, `map.test.ts`; export from `query/index.ts`.

**Produces:**

```ts
type Lens = "runtime" | "declaration";
type Place = { kind: "fleet" } | { kind: "host"; host: string };
type Shown = { jobs: boolean; targets: boolean; ordering: boolean; quiet: boolean };
type MapNode = { id: Id; label: string; kind: string; defined: boolean; detail: string | null; count?: number };
type MapEdge = { from: Id; to: Id; predicate: Predicate; strength: "hard" | "soft" | "order" | "declared" };
type Hidden = { reason: string; count: number; toggle: keyof Shown | null };
mapOf(view: View, place: Place, lens: Lens, shown: Shown): { nodes: MapNode[]; edges: MapEdge[]; hidden: Hidden[]; notes: string[] };
```

- Fleet: one node per host, `count` its units, `detail` its skipped rules if any. No edges.
- Host, runtime lens: units on that host. Hidden unless toggled: oneshot services (`jobs`), targets and sockets (`targets`), units with no hard or soft relation to another drawn unit (`quiet`). Timers are drawn beside what they start. Edges: `requires`, `requisite`, `binds-to`, `part-of` as hard; `wants` as soft; `after` as order when `ordering`; `starts` as hard.
- Host, declaration lens: the same units, plus each module that declares one, joined by `declared-in`. A module's `kind` is `module` or `input module`.
- A unit only ever named by another is a node with `defined: false`.
- `notes` carries the host's skipped rules.

- [ ] Tests on hand-written facts for each rule above, the hidden counts, and that the output is the same for shuffled facts.
- [ ] Implement. Tests pass. Commit.

### Task 2: export

**Files:** `src/core/src/cli/cli.ts` and its tests.

`orrery2 export <flake> --out <dir>` writes the newest snapshot (or `--rev`, or `--fresh`) as `<dir>/snapshot.json`: `{ rev, dirty, flake, at, facts }`.

- [ ] Tests: writes the snapshot it loaded; says how to take one when there is none; refuses with no `--out`.
- [ ] Implement. Tests pass. Commit.

### Task 3: the app

**Files:** `src/orrery2/src/app/` with `package.json`, `vite.config.ts`, `index.html`, `src/{main.tsx,App.tsx,route.ts,layout.ts,useSnapshot.ts,MapCanvas.tsx,Inspector.tsx,Ask.tsx,NotDrawn.tsx,tokens.css,orrery.css}` and tests for `route.ts`, `layout.ts` and `ask.ts`.

- `route.ts`: `#/<host>?lens=&sel=&show=jobs,targets` to a view and back.
- `layout.ts`: elk layered, nodes and edges sorted first.
- `ask.ts`: parses the ask box's text (`stops vik/caddy`) into a query and runs it against the view; pure.
- `Inspector`: `show` grouped by source, then `stops` and `needs` as lists, then `where`.
- `NotDrawn`: `hidden`, each with its toggle.
- Vite serves on a port that is not a contested default, with the core aliased to its source.

- [ ] Tests for the three pure modules, each failing first.
- [ ] Implement the components.
- [ ] `pnpm --filter @made-i-t/orrery2-app build` passes (tsc and vite).
- [ ] Commit.

### Task 4: the real fleet

- [ ] `orrery2 export` the fleet, run the app, and look at fleet, a host in each lens, a selected unit, and the not-drawn panel.
- [ ] Expected: the caretaker's dashed `wants` to `side-quests-schema` and the solid chain from `hippocampus-schema` are visible on vik.
- [ ] Fix what looking finds. Record a screenshot for the owner. Commit.
