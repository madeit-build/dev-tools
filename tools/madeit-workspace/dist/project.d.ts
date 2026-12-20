import { type ProjectResolution } from "./facts.ts";
import { type GitRun } from "./probe.ts";
export { DEFAULT_HOSTS, DEFAULT_ORG } from "./facts.ts";
export type { DirectorySource, Layer, ProjectContext, ProjectResolution, RefKind, Source, } from "./facts.ts";
export type { GitRun } from "./probe.ts";
export type ResolveInput = {
    cwd: string;
    sessionDir?: string | null;
    org?: string;
    hosts?: readonly string[];
};
export declare function resolveProject(input: ResolveInput, run?: GitRun): ProjectResolution;
export { CARD_LINE_MAX, fromCardLine, toCardLine, type CardProject, } from "./card.ts";
//# sourceMappingURL=project.d.ts.map