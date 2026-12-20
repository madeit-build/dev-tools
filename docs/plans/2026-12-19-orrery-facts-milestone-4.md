# orrery on facts, milestone 4: comparison

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans
> to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** `orrery2 diff <rev>` says what switching a host from one revision
to another would do to its units: which restart, reload, stop or are left
alone, and which unchanged units go down with them.

**Architecture:** a comparison is the declared facts of one snapshot against
another's. One pure function takes two views and returns rows; the command
line and the map both render those rows. Nothing new is extracted:
fingerprints and the restart switches have been in every snapshot since
milestone 1.

**Tech stack:** as before. No new dependency.

**Spec:** `docs/specs/2026-12-19-orrery-facts-design.md` (Fingerprints,
Queries, Milestones).

## Global constraints

- A unit changed when its fingerprint differs. Store hashes are scrubbed
  from every other string, so nothing else can tell.
- What a changed unit does follows NixOS's switch: `reload-if-changed`
  reloads it; `restart-if-changed = false` leaves it running on the old
  definition; otherwise `stop-if-changed` (the default) stops it before
  activation and starts it after, and without it the unit restarts after.
- A stop travels to unchanged units through `requires`, `requisite`,
  `binds-to` and `part-of`, read from the **old** revision: the system that
  is running when the stop happens is the old one. This is the caretaker
  incident, and the acceptance check below is that incident.
- orrery knows what is declared, not what is running. Every answer says so:
  a one-shot job that is not running when the switch happens is not
  interrupted.
- A host in one snapshot and not the other, or a host whose units rule was
  skipped in either, is said and not compared.

## Review focus

1. A unit with no fingerprint in one snapshot (a unit with no text): not
   reported as changed.
2. A unit renamed: one removed and one added, each said once.
3. A knock-on stop reached through two changed units: listed once, under
   the nearest.
4. A changed unit that is itself stopped by another changed unit: reported
   as changed, not also as a knock-on.
5. Comparing a snapshot with itself: nothing, said plainly.

---

### Task 1: the comparison

**Files:** create `src/orrery2/src/core/src/query/{compare.ts,compare.test.ts}`;
export from `query/index.ts`.

**Interfaces:**

- Produces: `compare(before: View, after: View, host?: string):
  Answer<Change>`, where

  ```ts
  type Effect =
    | "starts" // new in this revision
    | "stops and is removed"
    | "reloads"
    | "stops, then starts" // stop-if-changed
    | "restarts"
    | "keeps running on the old definition" // restart-if-changed = false
    | "stops with it"; // unchanged, and requires something that stops
  interface Change {
    unit: Id;
    changed: boolean;
    effect: Effect;
    // For "stops with it": the relation and the unit it goes down with.
    via: Predicate | null;
    through: Id | null;
    // Whether anything in the new revision would start it again.
    comesBack: boolean | null;
  }
  ```

  A knock-on unit comes back when it is itself changed and starts again, or
  when it is a running service something in the new revision wants or
  requires; a one-shot job that was interrupted does not.

- [ ] Tests first on hand-written fact sets, one per constraint and per
      review focus line, including the incident: `schema` changed with
      `stop-if-changed`, `caretaker` unchanged and `requires` it in the old
      revision, `wants` it in the new one.
- [ ] Implement. Run. Commit.

### Task 2: the command line

**Files:** modify `src/orrery2/src/core/src/cli/cli.ts`; tests beside it.

- `orrery2 diff <rev> [--rev <rev>] [--host <host>] [--json] [--because]`:
  from the snapshot at `<rev>` to the newest one, or to the one `--rev`
  names. Both must exist as snapshots; a missing one says how to take it.
- Text groups by host, then by effect, with knock-on stops under the unit
  they go down with.

- [ ] Tests first. Implement. Run. Commit.

### Task 3: the real fleet

- [ ] Take snapshots of the fleet at the commit before box.provisioning PR
      598 and at PR 598 itself (which changed `hippocampus-schema` while
      the caretaker still required the schema chain), and run `diff`.
      Expected: `side-quest-caretaker.service` stops with a schema unit and
      does not come back.
- [ ] The same from PR 599 onward. Expected: the caretaker is not in the
      list.
- [ ] Fix what the real fleet shows, tests first.

### Task 4: the map

**Files:** modify `cli.ts` (`export --against <rev>` writes the comparison
into `snapshot.json`), `query/map.ts` (a `deploy` lens: the runtime picture
with each node's effect, every affected unit always drawn), and the app
(`route.ts`, `MapCanvas.tsx`, `App.tsx`, `orrery.css`, `useSnapshot.ts`).

- [ ] Core tests first for the lens and the export. App tests for the pure
      parts.
- [ ] Implement. Look at it on the real fleet. Commit.

### Task 5: review

- [ ] Fresh review of the milestone. Fix. Push.
