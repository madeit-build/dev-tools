import { decide } from "./decide.js";
import { displayLine } from "./display.js";
import { DEFAULT_HOSTS, DEFAULT_ORG, SCHEMA_ID, } from "./facts.js";
import { probeDirectory, runGit } from "./probe.js";
export { DEFAULT_HOSTS, DEFAULT_ORG } from "./facts.js";
// The last resort when the input itself is unusable. It is labeled a folder so it cannot read as an answer.
function unusable() {
    const project = "unknown";
    const detail = "the working directory was not a usable path; pass --cwd or run from a directory that exists";
    return {
        schema: SCHEMA_ID,
        project,
        source: "folder",
        sessionSource: null,
        ours: null,
        ref: null,
        refKind: null,
        context: null,
        layers: [
            {
                where: "cwd",
                source: "git-common-dir",
                outcome: "failed",
                value: null,
                detail,
            },
            {
                where: "cwd",
                source: "folder",
                outcome: "used",
                value: project,
                detail: "a placeholder, because no directory name was available",
            },
        ],
        display: `${project} (a folder, not a git repo)`,
    };
}
export function resolveProject(input, run = runGit) {
    try {
        const hosts = input.hosts ?? DEFAULT_HOSTS;
        const cwd = probeDirectory(input.cwd, run, hosts);
        const session = input.sessionDir
            ? probeDirectory(input.sessionDir, run, hosts)
            : null;
        const decided = decide({
            cwd,
            session,
            org: input.org || DEFAULT_ORG,
            hosts,
        });
        return { ...decided, display: displayLine(decided) };
    }
    catch {
        return unusable();
    }
}
export { CARD_LINE_MAX, fromCardLine, toCardLine, } from "./card.js";
//# sourceMappingURL=project.js.map