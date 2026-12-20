import { SCHEMA_ID, } from "./facts.js";
export const CARD_LINE_MAX = 2048;
const PREFIX = `<!-- ${SCHEMA_ID} `;
const SUFFIX = " -->";
const CARD_LINE = new RegExp(`${PREFIX}(\\{[^\\n]*?\\})${SUFFIX}`);
const SOURCES = ["origin", "git-common-dir", "folder", "session"];
const DIRECTORY_SOURCES = ["origin", "git-common-dir", "folder"];
const SESSION_SOURCES = ["origin", "git-common-dir"];
const REF_KINDS = ["branch", "tag", "commit"];
const TEXT_MAX = 255;
const CONTROL = /[\u0000-\u001f]/;
// A ref is free text, so it is escaped until nothing in the JSON can open or close an HTML comment.
function commentSafe(json) {
    return json.replaceAll("--", "-\\u002d")
        .replaceAll("<", "\\u003c")
        .replaceAll(">", "\\u003e");
}
export function toCardLine(resolution) {
    const compact = {
        schema: resolution.schema,
        project: resolution.project,
        source: resolution.source,
        sessionSource: resolution.sessionSource,
        ours: resolution.ours,
        ref: resolution.ref,
        refKind: resolution.refKind,
        context: resolution.context,
    };
    return `${PREFIX}${commentSafe(JSON.stringify(compact))}${SUFFIX}`;
}
function isText(value) {
    return (typeof value === "string"
        && value.length > 0
        && [...value].length <= TEXT_MAX
        && !CONTROL.test(value));
}
const isOneOf = (options, value) => typeof value === "string" && options.includes(value);
const isNullOr = (check, value) => value === null || check(value);
function hasExactly(value, keys) {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return false;
    const own = Object.keys(value);
    return own.length === keys.length && keys.every((key) => own.includes(key));
}
function isContext(value) {
    return (hasExactly(value, ["project", "source", "ref", "refKind"])
        && isText(value.project)
        && isOneOf(DIRECTORY_SOURCES, value.source)
        && isNullOr(isText, value.ref)
        && isNullOr((kind) => isOneOf(REF_KINDS, kind), value.refKind));
}
// Mirrors schema/madeit-workspace-card-v1.json by hand, so reading a card needs no validator dependency.
function isCardProject(value) {
    if (!hasExactly(value, [
        "schema",
        "project",
        "source",
        "sessionSource",
        "ours",
        "ref",
        "refKind",
        "context",
    ]))
        return false;
    const sessionSourceFits = value.source === "session"
        ? isOneOf(SESSION_SOURCES, value.sessionSource)
        : value.sessionSource === null;
    return (value.schema === SCHEMA_ID
        && isText(value.project)
        && isOneOf(SOURCES, value.source)
        && sessionSourceFits
        && isNullOr((ours) => typeof ours === "boolean", value.ours)
        && isNullOr(isText, value.ref)
        && isNullOr((kind) => isOneOf(REF_KINDS, kind), value.refKind)
        && isNullOr(isContext, value.context));
}
// Everything on a card is untrusted when it is read back: anything that does not validate is no card line at all.
export function fromCardLine(text) {
    if (typeof text !== "string")
        return null;
    const match = CARD_LINE.exec(text);
    if (!match || match[0].length > CARD_LINE_MAX)
        return null;
    try {
        const parsed = JSON.parse(match[1]);
        return isCardProject(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=card.js.map