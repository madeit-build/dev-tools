# Environment Navigator: concept capture

**Date:** 2026-11-30
**Status:** Concept capture, plus a working probe. On 2026-11-30 Matt green-lit
hands-on exploration, and the read-only join described below exists on branch
`feat/environment-navigator` as `src/navigator`: a snapshot collector, the
join, and a drift report, tested against orrery's real box graph replayed
from its committed fixtures. The four-layer synthesis below is the part he
ratified ("Love it"). Nothing is filed as a side quest, and the probe is not
deployed anywhere.

## The idea

A web navigator for the fleet, generated from the Nix declarations themselves:
each declared web app or service gets a page with its details, click-through to
the service, its logs, and its metrics. Timers and systemd jobs show last run,
last status, and history. Actions (run now, reschedule) come later, if ever.

## What already exists: orrery

`src/orrery` in this repo (design approved 2026-08-21) evaluates a flake and
renders the fleet as an interactive graph: Fleet -> Host -> Service -> Part
zoom, Runtime/Declaration lenses sharing stable node ids (`service:box/caddy`),
declared edges solid and inferred edges dashed, a drop ledger for everything
not drawn, redaction on the artifact, a doctor command.

Orrery deliberately refuses to be the navigator, in its own words: "Live
runtime state... Reconciling declared against actual is a different tool, and
conflating them would make the diagram lie." Serving is gated on a deferred
authn decision. Editing is read-only, permanently.

## The shape that emerged

The navigator is a **sibling tool**, not an orrery expansion:

- It consumes `graph.json` plus a **live-state feed** keyed by orrery's stable
  ids (systemd state, timer last-run and history), shipped off box and vik the
  way the calendar-authorship producer already ships host state.
- Click-out from each node to the service itself, Grafana, and Loki. The
  orrery Inspector is the natural home for those links.
- Hosting makes the deferred authn decision real: tailnet-only, Tailscale
  identity as the gate (the per-service identity pattern, same as TSDProxy's
  one good idea).
- **Actions are phase two and are a Seraph problem**: a run-now button is
  remote execution authority, so it ships as attenuated, revocable, ledgered
  grants or it does not ship.
- Thumbnails are garnish and a whole subsystem. Last, if ever.

First probe that settles whether this lives: extend the graph view with live
systemd state per node for vik and box. If it gets opened instead of SSH, grow
it. If not, it was a link board with extra steps.

## Backstage, optionally

`graph.json` maps onto the Backstage catalog almost one to one: host ->
System, service -> Component (the stable id is the entity ref), vhost ->
website Component or API, datastore -> Resource, edges -> relations, declared
vs inferred carried as an annotation, module provenance as the source-location
annotation. Ranked paths:

1. A custom EntityProvider that reads `graph.json` and emits entities,
   generation-stamped so the catalog describes what booted. The real path.
2. Generated catalog-info.yaml. Rots immediately. No.
3. Backstage-the-shape on `graph.json` directly (the sibling above). 80% of
   the value, no platform to operate.

Open question, Matt's to answer: is Backstage for the fleet (path 3 wins) or
for the Made I.T. story (path 1 is tuition)?

## Where TypeNix fits

**TypeNix declares intent, orrery evaluates truth, the navigator joins live
state, Backstage is optional skin.** Each layer only trusts the one below it.

- Typed declarations attack orrery's dashed edges: semantics declared in a
  `.nix.d.ts` surface for the NixOS options the extractor projects are read,
  not inferred from Caddyfiles and env vars.
- TypeNix over orrery's projection functions in CI separates "the service is
  genuinely absent" from "the projection rotted after a nixpkgs bump," which
  today both land silently in the drop ledger.
- It is the editor end of the Declaration lens: the navigator links a service
  to the module that defined it; TypeNix makes arriving there good
  (go-to-definition, typed imports).

The hidden work item: upstream TypeNix typed Lib and Stdenv. The NixOS option
surface (`config.systemd.services`, `services.caddy.virtualHosts`, the Arbiter
topology) is untyped, and writing it is the contribution-shaped piece.
