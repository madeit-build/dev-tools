# navigator

The sibling orrery pointed at and declined to become.

Orrery renders what the Nix configuration *declares*. Its design says, in so
many words, that reconciling declared against actual is a different tool,
because conflating them would make the diagram lie. This is that different
tool. It never edits the graph and never touches a host: it joins orrery's
`graph.json` against a small live-state snapshot from each host, keyed by the
service node ids orrery already mints (`service:<host>/<unit>`), and reports
where the two views of the world disagree.

## The probe

Before any web UI, the question worth answering is whether the join itself
is useful. The deliverable is a drift report:

```sh
# on the host, or shipped from it:
src/navigator/collect/snapshot.sh > snapshot.json

# anywhere:
navigator report --graph graph.json --snapshot snapshot.json
navigator report --graph graph.json --snapshot snapshot.json --json
```

The report names declared services that failed, stopped, or are missing
from the host entirely; local units running that the graph does not declare;
and timers whose jobs last failed. Undeclared units are classified by their
symlink-resolved definition path, because on NixOS every generated unit
hides behind an /etc/systemd/system symlink: a unit still under /etc after
resolution is a hand-placed file (the loud drift), a unit resolving into
the Nix store is drift of a quieter kind, units named in orrery's drop
ledger are known and merely counted, and distro or template units are the
base system being itself. Flagging dbus as drift would train the reader to
ignore drift.

If this report earns its keep, the overlay it emits (`--json`) is exactly
what a web view needs: live state per declared node, ready to hang off
orrery's stable ids. If it doesn't, the web view would have been a link
board with extra steps, and we will have learned that for the price of a
join and a shell script.

## Pieces

- `collect/snapshot.sh` — the producer. Runs on a host, asks systemd
  questions, changes nothing, emits one JSON document. Timestamps are
  converted to UTC at the producer.
- `src/core` (`@made-i-t/navigator-core`) — the snapshot and graph-slice
  schemas, the join, and the report renderer. The graph is consumed as a
  data contract, not a code dependency, so orrery's model can grow without
  dragging this tool along.
- `src/cli` (`@made-i-t/navigator-cli`) — `navigator report`.

## Deliberately not here

- **No actions.** A run-now button is remote execution authority on someone
  else's machine. That is a Seraph-shaped problem (attenuated, revocable,
  ledgered grants) and it stays phase two.
- **No serving or auth yet.** Reading a snapshot file needs neither. Hosting
  this makes orrery's deferred authn decision real, and the obvious answer
  when we get there is tailnet-only with Tailscale identity as the gate.
- **No thumbnails.** Garnish, and a whole subsystem. Last, if ever.
- **Darwin.** The snapshot is systemd-shaped. Martinez's live half is
  launchd, a second collector with the same schema, when it earns one.
