import { type DirectoryFacts } from "./facts.ts";
export type GitRun = (dir: string, args: readonly string[]) => {
    code: number;
    stdout: string;
};
export declare const ALLOWED_GIT_ARGS: readonly (readonly string[])[];
export declare const runGit: GitRun;
export declare function probeDirectory(dir: string, run?: GitRun, hosts?: readonly string[]): DirectoryFacts;
export declare function gitCanStart(run?: GitRun): boolean;
//# sourceMappingURL=probe.d.ts.map