# Fixtures

**graph.fixture.json** is real fleet data, produced without Nix by replaying
orrery's extract pipeline (`buildGraph`) over the raw projections orrery
committed under `src/orrery/src/extract/src/fixtures/` (captured from the
real box.provisioning evaluation on 2026-08-21). It is the same graph the
pipeline tests build; the replay script was a scratch test, run once and
deleted, because the graph it emits is the artifact that matters. On a real
run this file is simply the output of `orrery <flake>`.

Do not edit it by hand. If orrery's fixtures change, regenerate it the same
way and let the diff say what moved.

**snapshot.fixture.json** is synthetic and partial by design. It plants one
case of every finding kind (a failed service, a stopped long-running service,
a oneshot whose last run failed, a oneshot with no timer) against real
declared services from the graph fixture, plus one case of every undeclared
classification bucket: a hand-placed unit file (drift), a Nix-store unit the
graph never saw (drift of a quieter kind), two drop-ledger units (counted as
known, not flagged), a distro-packaged unit and a template instance (counted
as base system, not flagged). Most declared services therefore report as
not-loaded in tests; that is the fixture's shape, not a bug.
