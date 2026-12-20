import { DEFAULT_HOSTS, SCHEMA_ID, } from "./facts.js";
const SOURCES = [
    "origin",
    "git-common-dir",
    "folder",
];
function onKnownHost(facts, org) {
    return (facts.origin !== null
        && org.hosts.some((host) => host.toLowerCase() === facts.origin.host));
}
function isOurs(facts, org) {
    if (!facts.origin)
        return null;
    return (onKnownHost(facts, org)
        && facts.origin.owner.toLowerCase() === org.name.toLowerCase());
}
// A repo that is not ours keeps its owner, and its host when that is not a forge we use,
// so it can never read like one of ours.
function originName(facts, org) {
    if (!facts.origin)
        return null;
    if (isOurs(facts, org))
        return facts.origin.name;
    const ownerAndName = `${facts.origin.owner}/${facts.origin.name}`;
    return onKnownHost(facts, org)
        ? ownerAndName
        : `${facts.origin.host}/${ownerAndName}`;
}
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
// A folder can be named anything, a line break included. A project name is one line.
function oneLine(name) {
    return name === null ? null : name.replace(CONTROL_CHARACTERS, "_");
}
function valueOf(facts, source, org) {
    if (source === "origin")
        return originName(facts, org);
    if (source === "git-common-dir")
        return oneLine(facts.repoFolder);
    return oneLine(facts.folder);
}
function nameOf(facts, org) {
    const source = SOURCES.find((each) => valueOf(facts, each, org) !== null) ?? "folder";
    return {
        name: valueOf(facts, source, org) ?? facts.folder,
        source,
        ours: isOurs(facts, org),
    };
}
function sameRepo(a, b) {
    if (a.commonDir !== null && a.commonDir === b.commonDir)
        return true;
    if (!a.origin || !b.origin)
        return false;
    if (a.origin.host !== b.origin.host)
        return false;
    return (a.origin.owner.toLowerCase() === b.origin.owner.toLowerCase()
        && a.origin.name === b.origin.name);
}
function describe(facts, source, org) {
    const inRepo = facts.commonDir !== null;
    if (source === "origin") {
        if (!facts.origin)
            return inRepo ? "the repo has no origin remote" : "not a git repo";
        return isOurs(facts, org)
            ? `the origin remote is in ${org.name}`
            : `the origin remote is ${facts.origin.owner} on ${facts.origin.host}, which is not ${org.name} on ${org.hosts.join(" or ")}`;
    }
    if (source === "git-common-dir")
        return inRepo
            ? "the folder that holds the repo's git directory"
            : "not a git repo";
    return "the directory's own name";
}
function layersFor(where, facts, org, used) {
    return SOURCES.map((source) => {
        const failure = facts.failures.find((each) => each.source === source);
        if (failure)
            return {
                where,
                source,
                outcome: "failed",
                value: null,
                detail: failure.detail,
            };
        const value = valueOf(facts, source, org);
        const outcome = value === null ? "absent" : source === used ? "used" : "available";
        return {
            where,
            source,
            outcome,
            value,
            detail: describe(facts, source, org),
        };
    });
}
export function decide(input) {
    const { cwd, session } = input;
    const org = { name: input.org, hosts: input.hosts ?? DEFAULT_HOSTS };
    const cwdNamed = nameOf(cwd, org);
    // A session that started in a plain folder never wins: its name would be a fallback labeled as an answer.
    const sessionWins = cwdNamed.ours !== true && session !== null && session.commonDir !== null;
    if (!sessionWins) {
        return {
            schema: SCHEMA_ID,
            project: cwdNamed.name,
            source: cwdNamed.source,
            sessionSource: null,
            ours: cwdNamed.ours,
            ref: cwd.ref,
            refKind: cwd.refKind,
            context: null,
            layers: [
                ...layersFor("cwd", cwd, org, cwdNamed.source),
                ...(session ? layersFor("session", session, org, null) : []),
            ],
        };
    }
    const sessionNamed = nameOf(session, org);
    const context = sameRepo(cwd, session)
        ? null
        : {
            project: cwdNamed.name,
            source: cwdNamed.source,
            ref: cwd.ref,
            refKind: cwd.refKind,
        };
    return {
        schema: SCHEMA_ID,
        project: sessionNamed.name,
        source: "session",
        sessionSource: sessionNamed.source === "origin" ? "origin" : "git-common-dir",
        ours: sessionNamed.ours,
        ref: session.ref,
        refKind: session.refKind,
        context,
        layers: [
            ...layersFor("cwd", cwd, org, null),
            ...layersFor("session", session, org, sessionNamed.source),
        ],
    };
}
//# sourceMappingURL=decide.js.map