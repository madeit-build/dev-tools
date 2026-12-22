/** OpenTelemetry's canonical numbers. A collector reading these expects them. */
declare const SEVERITY_NUMBER: {
    readonly DEBUG: 5;
    readonly INFO: 9;
    readonly WARN: 13;
    readonly ERROR: 17;
};
export type Severity = keyof typeof SEVERITY_NUMBER;
export interface Resource {
    readonly "service.name": string;
    readonly "service.version": string;
    readonly "deployment.environment": string;
    readonly "madeit.repo": string;
    readonly "madeit.component": string;
}
export interface LogRecord {
    readonly Timestamp: string;
    readonly SeverityNumber: number;
    readonly SeverityText: Severity;
    readonly Body: string;
    readonly TraceId?: string;
    readonly SpanId?: string;
    readonly Resource: Resource;
    readonly Attributes: Record<string, unknown>;
}
export interface RecordOptions {
    readonly resource: Resource;
    readonly severity: Severity;
    /** Fixed per event. Interpolated data belongs in attributes, never here. */
    readonly body: string;
    readonly event: string;
    readonly attributes?: Record<string, unknown>;
    readonly traceId?: string;
    readonly spanId?: string;
    readonly at?: Date;
}
export declare function buildRecord(opts: RecordOptions): LogRecord;
export {};
//# sourceMappingURL=record.d.ts.map