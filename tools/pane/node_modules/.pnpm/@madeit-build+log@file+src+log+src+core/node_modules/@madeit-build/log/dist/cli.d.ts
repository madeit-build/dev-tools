#!/usr/bin/env node
export interface CliIo {
    readonly stdin: NodeJS.ReadableStream;
    readonly stdout: {
        write(chunk: string | Uint8Array): unknown;
        on?(event: string, listener: (...args: unknown[]) => void): unknown;
        once?(event: string, listener: (...args: unknown[]) => void): unknown;
        off?(event: string, listener: (...args: unknown[]) => void): unknown;
    };
}
export declare function main(argv: string[], env: Record<string, string | undefined>, io: CliIo): Promise<number>;
//# sourceMappingURL=cli.d.ts.map