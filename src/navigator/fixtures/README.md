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
a oneshot whose last run failed, a oneshot with no timer, a local unit the
graph does not declare, one of those cross-referenced against the graph's
drop ledger, a base-system unit that must NOT be flagged) against real
declared services from the graph fixture. Most declared services therefore
report as not-loaded in tests; that is the fixture's shape, not a bug.
