/** The conventional variable for handing trace context to a child process. */
export declare const TRACEPARENT_ENV = "TRACEPARENT";
export declare function mintTraceparent(): string;
export declare function parseTraceparent(value: string | undefined): {
    traceId: string;
    spanId: string;
} | null;
//# sourceMappingURL=trace.d.ts.map