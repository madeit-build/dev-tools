import { type Sink } from "./sink.ts";
export { fileSink, stdoutSink, stderrSink, type Sink } from "./sink.ts";
export { mintTraceparent, TRACEPARENT_ENV } from "./trace.ts";
export type { LogRecord, Resource, Severity } from "./record.ts";
export interface LoggerOptions {
    readonly service: string;
    readonly version: string;
    readonly environment: string;
    readonly repo: string;
    readonly component: string;
    readonly sinks: readonly Sink[];
}
export interface Logger {
    debug(event: string, body: string, attributes?: Record<string, unknown>): void;
    info(event: string, body: string, attributes?: Record<string, unknown>): void;
    warn(event: string, body: string, attributes?: Record<string, unknown>): void;
    error(event: string, body: string, attributes?: Record<string, unknown>): void;
    /** A logger whose records all carry this trace. Junk yields untraced records. */
    withTrace(traceparent: string | undefined): Logger;
}
export declare function getLogger(opts: LoggerOptions): Logger;
//# sourceMappingURL=index.d.ts.map