# orrery on facts, milestone 3: layers (health and notes)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans
> to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** what a doctor run saw and what a person wrote sit on the same map
as what the flake declares, each with its source and its age, and
`why-red <host>` groups a host's failing checks by the dependency they share.

**Architecture:** two observers turn an outside file into facts: a doctor
sink into `health` facts about checks, a notes file into `note` facts. A
pure rule infers which unit a check is about. A view is the snapshot plus
those layers, so every existing query sees them with no change. Nothing
observed or noted is ever written into a snapshot in the store.

**Tech stack:** as milestones 1 and 2. No new dependency.

**Spec:** `docs/specs/2026-12-19-orrery-facts-design.md` (The central idea,
Components item 5, Security: Notes, Observability).

## Global constraints

- An observed fact with no age is a lie. Every `health` fact carries the
  time its sink was written, and every surface that shows health shows how
  old it is.
- A sink without its completion line is a run that did not finish. Its rows
  are kept and the host is marked incomplete; it never reads as a clean run.
- Which unit a check is about is inferred from names, and an inferred
  `checks` fact is drawn and printed as inferred. A red unit is never a guess
  presented as a measurement.
- Observers read a file the person named. orrery runs no command on a host
  and has no default path that writes into a flake.
- `orrery2 note` appends to the notes file and to nothing else. The app
  never writes.
- Text from a sink or a notes file passes through `printable` and
  `scrubText` before it becomes a fact.
- The sink format belongs to box.provisioning's doctor: three tab separated
  fields `section`, `label`, `status`, and the completion line
  `__complete__\t__complete__\tok`.

## Review focus

1. A sink row that is not three fields, or whose status is not ok, warn or
   fail: refused with its line number, the rest still read.
2. A label holding a slash, a tab-free but odd label, or two rows with the
   same section and label: ids stay valid and nothing is silently merged.
3. A check whose words match two units, or none: both `checks` facts, or a
   check about no unit that `why-red` still lists.
4. A sink for a host the snapshot does not have: said, not drawn.
5. A notes file with a line that is not a note, or a note about something
   the snapshot does not have: the line is reported, the note is kept and
   listed as about nothing here.

---

### Task 1: the doctor observer

**Files:** create `src/orrery2/src/core/src/observe/{doctor.ts,doctor.test.ts,index.ts}`.

**Interfaces:**

- Produces: `readSink(text: string, host: string, at: string): Observed`,
  where `Observed = { facts: Fact[]; problems: string[] }`. One `health`
  fact per row, subject `checkId(host, section, label)`, object the status,
  source `{ kind: "observed", by: "doctor", at }`. A `check` also gets
  `is "check"` and `on host:<host>`. A sink with no completion line adds
  `host:<host> skipped "doctor: the run did not finish"`, observed.

- [ ] Tests first: a complete sink, an unfinished one, a row with two
      fields, an unknown status, a repeated row (the later one wins and the
      repeat is a problem), a label with a slash, control characters in a
      label.
- [ ] Implement. Run the suite. Commit.

### Task 2: which unit a check is about

**Files:** create `src/orrery2/src/core/src/observe/{about.ts,about.test.ts}`.

**Interfaces:**

- Produces: `inferChecks(v: View, checks: Fact[]): Fact[]`, returning
  `checks` facts with source `{ kind: "inferred", rule: "check-names" }`.
  A check is about a unit on its own host when the unit's full name appears
  in the label, or the unit's base name (the name without its suffix, four
  characters or longer) appears in the label or equals the section, as a
  whole word.

- [ ] Tests first: full name, base name as a word, a base name inside a
      longer word (no match), two units matched, none matched, a unit on
      another host (no match), a timer and its service sharing a base name
      (the service only).
- [ ] Implement. Run. Commit.

### Task 3: notes

**Files:** create `src/orrery2/src/core/src/observe/{notes.ts,notes.test.ts}`.

**Interfaces:**

- The notes file is JSON lines: `{ "about": "<id>", "text": "...",
"by": "...", "at": "<ISO time>" }`.
- Produces: `readNotes(text: string): Observed` (a `note` fact per line,
  source noted) and `noteLine(about: Id, text: string, by: string, at:
string): string`.

- [ ] Tests first: a round trip through `noteLine` and `readNotes`, a line
      that is not JSON, a note about something that is not an id, text with
      a store path and a control character.
- [ ] Implement. Run. Commit.

### Task 4: layers in a view, and the two queries

**Files:** create `src/orrery2/src/core/src/query/{health.ts,health.test.ts}`;
modify `query/index.ts`.

**Interfaces:**

- Produces: `healthOf(v: View, unit: Id): { status: "ok" | "warn" | "fail"
| null; checks: HealthRow[] }`, the worst status among checks about the
  unit, each row saying whether the link is inferred and when it was seen.
- Produces: `whyRed(v: View, host: string): Answer<RedGroup>`. Each failing
  or warning check is about zero or more units; each such unit is itself
  plus everything it needs. Groups are chosen greedily: the unit that the
  most failing checks reach, nearest first on a tie, then the next among
  what is left. A dependency that a passing check also needs is never
  offered. Checks about no unit group under the doctor's own section, last.
- Produces: `dark(v: View, host: string): Answer<{ unit: Id }>`, the units
  no check is about and no note mentions.

- [ ] Tests first, on small hand-written fact sets, including the
      acceptance shape: three failing checks about three units that all
      need one database give one group named for the database.
- [ ] Implement. Run. Commit.

### Task 5: the command line

**Files:** modify `src/orrery2/src/core/src/cli/cli.ts`, `doctor.ts`; tests
beside them.

- `--health <host>=<file>` (repeatable) and `--notes <file>`, or
  `ORRERY_HEALTH` (comma separated `host=file`) and `ORRERY_NOTES`. Queries
  load them into the view. A sink's age is its file's modification time.
- `why-red <host>`, `dark <host>`, and `note <thing> <text...> --notes
<file>`, which appends one line and prints what it wrote.
- `show` and `stops` already print whatever facts the view holds; `show`
  groups by source, so health and notes appear with no change. Check that
  with a test.
- `doctor` gains: each configured sink and the notes file is readable, and
  how old it is.
- `export` writes the layers into `snapshot.json` under `layers`, each with
  its age.

- [ ] Tests first for argument parsing, `note` appending, and `export`.
- [ ] Implement. Run. Commit.

### Task 6: the Health lens

**Files:** modify `query/map.ts` (a node gains `health`), the app's
`MapCanvas.tsx`, `Inspector.tsx`, `route.ts`, `orrery.css`, `useSnapshot.ts`.

- `mapOf` with lens `health` draws the runtime picture and gives each node
  `health: { status, inferred, at } | null`. A unit with a failing check is
  always drawn, as a selected unit is.
- The app shows status as a word and a mark on the unit, dashed when the
  link is inferred, and the age of the observation in the header. The
  inspector lists the checks and notes about the selection.
- Drafting a note in the browser and exporting it is left for after this
  milestone's review; the inspector shows the `orrery2 note` command to run.

- [ ] Core tests first for the lens. App tests for the route.
- [ ] Implement. Build. Commit.

### Task 7: the real fleet

- [ ] Read a real sink from a host's last deploy without running anything
      on the host that probes a service, and run `why-red`.
- [ ] Look at the Health lens. Fix what looking finds, tests first.
- [ ] Record how many checks found a unit by name and how many did not.
- [ ] Fresh review of the milestone. Fix. Push.
