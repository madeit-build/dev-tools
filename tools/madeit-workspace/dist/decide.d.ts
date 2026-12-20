import { type DirectoryFacts, type ProjectResolution } from "./facts.ts";
export declare function decide(input: {
    cwd: DirectoryFacts;
    session: DirectoryFacts | null;
    org: string;
    hosts?: readonly string[];
}): Omit<ProjectResolution, "display">;
//# sourceMappingURL=decide.d.ts.map