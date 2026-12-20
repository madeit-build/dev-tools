"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.printable = exports.isSecretName = exports.REDACTED = void 0;
exports.scrubText = scrubText;
exports.toRepoPath = toRepoPath;
exports.cleanText = cleanText;
exports.cleanId = cleanId;
exports.sanitizeFact = sanitizeFact;
exports.isoTime = isoTime;
exports.cleanFlakeRef = cleanFlakeRef;
const ids_1 = require("./ids");
const predicates_1 = require("./predicates");
exports.REDACTED = "<redacted>";
// Nix base32 excludes e, o, t, and u. Matching the real alphabet is what keeps
// a path that merely starts with /nix/store from being mangled.
const STORE_HASH = "[0-9a-df-np-sv-z]{32}";
const STORE_PATH_PREFIX = new RegExp(`^/nix/store/${STORE_HASH}-[^/]+/(.*)$`);
// The name is kept and the hash dropped: the name says what runs, the hash is
// machine-specific churn and a local filesystem detail.
const STORE_PATH_ANYWHERE = new RegExp(`/nix/store/${STORE_HASH}-([^/\\s]+)`, "g");
// Any absolute path under any user's home, on macOS or Linux.
// Followed by a slash, a space, a quote or the end: "Sync /home/alice" names
// a user just as "/home/alice/x" does.
const HOME_PATH_ANYWHERE = /\/(?:Users|home)\/[^/\s'"]+(?=[/\s'"]|$)/g;
// A home path whose tail sits inside a repo, where a repo-relative path is
// both possible and more useful than a tilde.
const HOME_REPO_PATH = /^\/(?:Users|home)\/[^/]+\/(?:.*\/)?[^/]+\/((?:nix|src|docs)\/.*)$/;
// For any free-form string that may embed paths.
function scrubText(text) {
    return text.replace(STORE_PATH_ANYWHERE, "<store>/$1")
        .replace(HOME_PATH_ANYWHERE, "~");
}
// For a source file: the path inside the flake or the repo.
function toRepoPath(path) {
    const store = STORE_PATH_PREFIX.exec(path);
    if (store)
        return store[1];
    const home = HOME_REPO_PATH.exec(path);
    if (home)
        return home[1];
    return scrubText(path);
}
// Matches on the NAME, never the value. That a service reads a secret called
// X is worth knowing; the value never is. url, dsn and connection are here
// because a connection string routinely carries a password in its userinfo.
const SECRET_NAME = /(secret|password|passwd|_pw\b|pw_|token|api[_-]?key|apikey|access[_-]?key|credential|private[_-]?key|ssh[_-]?key|signing|salt|cert|pem|auth|bearer|session|cookie|dsn|connection[_-]?string|database[_-]?url)/i;
const isSecretName = (name) => SECRET_NAME.test(name);
exports.isSecretName = isSecretName;
// sops-nix and systemd's LoadCredential. Neither holds a secret at evaluation
// time, but a path into either says a secret lands there, and the file name
// often names the credential.
const SECRET_VALUE_PATH = /\/run\/(?:secrets|credentials)\//;
const EVIDENCE_KEY = /^([A-Za-z0-9_.-]+)\s*=/;
// A second line of defence, for free text a rule did keep (a description, an
// inferred fact's evidence). It is pattern matching, so it is not the
// control: the control is that rules keep no free text they can avoid.
// Each of these keeps the name and loses the value:
//   --token abc, --api-key=abc      a flag whose name is secret-shaped
//   DB_PASSWORD=abc                 an assignment whose name is
//   scheme://user:abc@host          a password in a URL's userinfo
//   Authorization: Bearer abc       a header's value
const SECRET_FLAG = /(--?[A-Za-z][A-Za-z0-9_-]*)(=|\s+)(?!-)(\S+)/g;
const ASSIGNMENT = /\b([A-Za-z_][A-Za-z0-9_]*)=(\S+)/g;
// The whole userinfo goes, name and all: `redis://:pw@host` has no name, and
// a token-only URL has no colon. git@ is a convention and not a credential.
const URL_USERINFO = /([a-z][a-z0-9+.-]*:\/\/)(?!git@)[^\s/@'"]+@/gi;
const AUTH_HEADER = /\b((?:proxy-)?authorization\s*:\s*)[^'"\n]+/gi;
// The name pattern with its word boundaries taken out: once characters have
// been removed, where a word ends is exactly what cannot be trusted.
const SECRET_NAME_ANYWHERE = new RegExp(SECRET_NAME.source.replace(/\\b/g, ""), "i");
const URL_USERINFO_ANYWHERE = /:\/\/[^\s/]*@/;
function redactInline(text) {
    return text
        .replace(AUTH_HEADER, `$1${exports.REDACTED}`)
        .replace(URL_USERINFO, `$1${exports.REDACTED}@`)
        .replace(SECRET_FLAG, (whole, flag, gap) => (0, exports.isSecretName)(flag) ? `${flag}${gap}${exports.REDACTED}` : whole)
        .replace(ASSIGNMENT, (whole, name) => (0, exports.isSecretName)(name) ? `${name}=${exports.REDACTED}` : whole);
}
// Text from a flake ends up in a terminal and in a browser. A tab becomes a
// space and every other control character a question mark, so a description
// cannot move a cursor, retitle a window or forge a line of output.
const CONTROL = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/g;
// Characters that draw nothing: format controls (zero widths, direction
// overrides, the tag block), everything Unicode says to ignore by default
// (variation selectors, fillers) and the two line separators. A reader
// cannot see them and a model reading the same text can. They come out
// first, before any pattern runs, so one cannot split a secret's name or a
// path and walk it past the redactor.
const UNSEEN = /[\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;
const seen = (text) => text.replace(UNSEEN, "");
const printable = (text) => seen(text).replace(/\t/g, " ").replace(CONTROL, "?");
exports.printable = printable;
// For any free text on its way to a fact, whoever wrote it: Nix, a doctor or
// a person.
function cleanText(given) {
    const text = seen(given);
    if (text === given)
        return redacted(text);
    // An unseen character may have stood for a space or for nothing, and each
    // reading can hide a secret the other shows: "--token" glued to its value,
    // or a name cut in two. If either reading holds one, none of it is kept.
    // Two of them can beat both readings, one cutting a name and one standing
    // for the space. So this fails closed: hidden characters beside anything
    // secret-shaped, a name or a URL's userinfo, and nothing is kept.
    if ([text, given.replace(UNSEEN, " ")].some((reading) => SECRET_NAME_ANYWHERE.test(reading)
        || URL_USERINFO_ANYWHERE.test(reading)))
        return exports.REDACTED;
    const spaced = redacted(given.replace(UNSEEN, " "));
    const joined = redacted(text);
    return spaced.includes(exports.REDACTED) || joined.includes(exports.REDACTED)
        ? exports.REDACTED
        : joined;
}
const redacted = (text) => SECRET_VALUE_PATH.test(text)
    ? exports.REDACTED
    : (0, exports.printable)(scrubText(redactInline(text)));
function cleanEvidence(evidence) {
    const key = EVIDENCE_KEY.exec(seen(evidence));
    if (key && (0, exports.isSecretName)(key[1]))
        return exports.REDACTED;
    return cleanText(evidence);
}
// A module's id is built from the file Nix named, which is a store path or a
// path into somebody's home until this runs.
function cleanId(given) {
    const id = seen(given);
    const { kind, name } = (0, ids_1.parseId)(id);
    // Scrubbed like any text: Nix lets an attribute be named anything, a store
    // path or a path into somebody's home included.
    return (0, exports.printable)(scrubText(kind === "module" ? `module:${toRepoPath(name)}` : id));
}
function cleanSource(source) {
    if (source.kind === "inferred")
        return { ...source, evidence: cleanEvidence(source.evidence) };
    if (source.kind === "declared")
        return source;
    return { ...source, by: cleanText(source.by) };
}
// Everything that reaches a snapshot goes through here. Pure, so the same
// facts always sanitize to the same facts.
function sanitizeFact(fact) {
    // Decided by the predicate, never by what the text looks like: a
    // description that happens to read "host:x" is still a description.
    const object = predicates_1.PREDICATES[fact.predicate]?.object === "id" && (0, ids_1.isId)(fact.object)
        ? cleanId(fact.object)
        : typeof fact.object === "string"
            ? cleanText(fact.object)
            : fact.object;
    return {
        ...fact,
        subject: cleanId(fact.subject),
        object,
        source: cleanSource(fact.source),
    };
}
// A moment, in the one spelling a fact holds. Whatever else a caller hands
// over is refused: this string is printed beside every observation.
function isoTime(text) {
    const at = Date.parse(text);
    if (Number.isNaN(at))
        throw new Error("not a time");
    return new Date(at).toISOString();
}
// The flake a person pointed at, as it may be written down. It is whatever
// they typed, so it can be a path into their home or a URL carrying a token.
// git@ is the one userinfo that is a convention and not a credential.
const USERINFO = /(:\/\/)(?!git@)[^\s/@]+@/g;
const QUERY_PARAMETER = /([?&])([^=&\s]+)=([^&\s]*)/g;
// The parameters Nix itself defines for a flake reference. Anything else is
// somebody's own, and its value is not ours to write down.
const SAFE_PARAMETERS = new Set([
    "dir",
    "ref",
    "rev",
    "narHash",
    "submodules",
    "shallow",
    "lastModified",
    "revCount",
    "host",
]);
function cleanFlakeRef(flakeRef) {
    return (0, exports.printable)(scrubText(seen(flakeRef)))
        .replace(USERINFO, `$1${exports.REDACTED}@`)
        .replace(QUERY_PARAMETER, (whole, lead, name) => SAFE_PARAMETERS.has(name) ? whole : `${lead}${name}=${exports.REDACTED}`);
}
//# sourceMappingURL=sanitize.js.map