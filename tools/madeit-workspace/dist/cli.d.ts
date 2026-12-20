#!/usr/bin/env node
export type CliIo = {
    out(text: string): void;
    env: NodeJS.ProcessEnv;
    cwd: string;
};
export declare function main(argv: string[], io: CliIo): number;
//# sourceMappingURL=cli.d.ts.map