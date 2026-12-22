/** OpenTelemetry's canonical numbers. A collector reading these expects them. */
const SEVERITY_NUMBER = { DEBUG: 5, INFO: 9, WARN: 13, ERROR: 17 };
export function buildRecord(opts) {
    return {
        Timestamp: (opts.at ?? new Date()).toISOString(),
        SeverityNumber: SEVERITY_NUMBER[opts.severity],
        SeverityText: opts.severity,
        Body: opts.body,
        ...(opts.traceId === undefined ? {} : { TraceId: opts.traceId }),
        ...(opts.spanId === undefined ? {} : { SpanId: opts.spanId }),
        Resource: opts.resource,
        Attributes: { ...opts.attributes, "madeit.event": opts.event },
    };
}
//# sourceMappingURL=record.js.map