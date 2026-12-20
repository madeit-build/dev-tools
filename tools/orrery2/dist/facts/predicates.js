"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isRelation = exports.PREDICATES = void 0;
// The vocabulary. Closed on purpose: a fact store with open predicates turns
// into a junk drawer, and a rule that invents one fails its test.
//
// `relation` predicates join two subjects and are what a walk follows.
// The rest are attributes, shown in an inspector and never walked.
const relation = { object: "id", relation: true };
const attribute = { object: "value", relation: false };
exports.PREDICATES = {
    // What a subject is: host, service, timer, target, socket, module.
    is: attribute,
    on: relation,
    // What a host runs: nixos or darwin. A view needs it to know whose
    // switch rules apply.
    platform: attribute,
    // systemd, by strength. Only the first four carry a stop from one unit to
    // another; `wants` and `after` never do.
    requires: relation,
    requisite: relation,
    "binds-to": relation,
    "part-of": relation,
    wants: relation,
    after: relation,
    // A timer or socket and the unit it starts.
    starts: relation,
    schedule: attribute,
    description: attribute,
    exec: attribute,
    "runs-as": attribute,
    lifecycle: attribute,
    // What a deploy does to this unit when its definition changed.
    "restart-if-changed": attribute,
    "stop-if-changed": attribute,
    "reload-if-changed": attribute,
    // A hash of the unit as rendered, taken inside Nix. The sanitizer removes
    // store hashes from every string, so without this a package bump would be
    // invisible to a comparison.
    fingerprint: attribute,
    "declared-in": relation,
    // Why a candidate has no facts of its own, or why a rule produced none.
    skipped: attribute,
    // Observed and noted, in later milestones. Registered now so the shape of
    // a snapshot does not change when they arrive.
    health: attribute,
    checks: relation,
    note: attribute,
};
const isRelation = (predicate) => exports.PREDICATES[predicate].relation;
exports.isRelation = isRelation;
//# sourceMappingURL=predicates.js.map