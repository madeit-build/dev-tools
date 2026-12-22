import { type LogRecord } from "./record.ts";
export type Sink = (record: LogRecord) => void;
export declare function stdoutSink(): Sink;
export declare function stderrSink(): Sink;
export declare function fileSink(filePath: string): Sink;
/**
 * Write to every sink, and survive any of them.
 *
 * A sink that throws is disabled rather than retried: the failure is almost
 * always permanent (an unwritable path, a closed stream), and retrying it on
 * every record turns one broken sink into a per-call exception handler on the
 * hot path.
 */
export declare function fanOut(sinks: readonly Sink[]): Sink;
//# sourceMappingURL=sink.d.ts.map