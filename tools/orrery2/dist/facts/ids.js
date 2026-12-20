"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkId = exports.unitId = exports.moduleId = exports.hostId = exports.fleetId = exports.KINDS = void 0;
exports.parseId = parseId;
exports.isId = isId;
// Kinds a host owns lead with the host, which is what keeps one host's caddy
// distinct from another's.
const HOSTED = ["unit", "check", "vhost", "port", "datastore"];
const HOSTLESS = ["fleet", "host", "module", "identity"];
exports.KINDS = [...HOSTED, ...HOSTLESS];
const hosted = (kind) => HOSTED.includes(kind);
const fleetId = () => "fleet:fleet";
exports.fleetId = fleetId;
const hostId = (name) => `host:${name}`;
exports.hostId = hostId;
const moduleId = (repoPath) => `module:${repoPath}`;
exports.moduleId = moduleId;
// The unit keeps its suffix: caddy.service and caddy.socket are two things,
// and a dependency names its target with the suffix on.
const unitId = (host, unit) => `unit:${host}/${unit}`;
exports.unitId = unitId;
const checkId = (host, section, label) => `check:${host}/${section}/${label}`;
exports.checkId = checkId;
function parseId(id) {
    const at = id.indexOf(":");
    if (at <= 0)
        throw new Error(`malformed id, no kind before a colon: ${id}`);
    const kind = id.slice(0, at);
    if (!exports.KINDS.includes(kind))
        throw new Error(`unknown kind in id: ${id}`);
    const rest = id.slice(at + 1);
    if (!hosted(kind))
        return { kind, host: null, name: rest };
    const slash = rest.indexOf("/");
    if (slash <= 0)
        throw new Error(`malformed id, a ${kind} needs a host and a name: ${id}`);
    return { kind, host: rest.slice(0, slash), name: rest.slice(slash + 1) };
}
function isId(value) {
    if (typeof value !== "string")
        return false;
    try {
        parseId(value);
        return true;
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=ids.js.map