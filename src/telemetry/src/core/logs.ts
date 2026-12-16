// Log records as one OTLP logs request, encoded by the OpenTelemetry SDK.
import { SeverityNumber } from "@opentelemetry/api-logs";
import { JsonLogsSerializer } from "@opentelemetry/otlp-transformer";
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
} from "@opentelemetry/sdk-logs";
import type { Attributes, Source, TelemetryRequest } from "./request.ts";
import { resourceOf } from "./resource.ts";

export type { Attributes, Source, TelemetryRequest } from "./request.ts";

export type Severity = "DEBUG" | "INFO" | "WARN" | "ERROR";

// `time` is when the thing happened. Left out, it is when the entry was encoded.
// `severityText` is the source's own word for the severity, when it has one
// that is not ours ("Critical", "Notice"). Left out, it is the level's name.
export type LogEntry = {
  severity: Severity;
  severityText?: string;
  body: string;
  attributes?: Attributes;
  time?: Date;
};

const NUMBER: Record<Severity, SeverityNumber> = {
  DEBUG: SeverityNumber.DEBUG,
  INFO: SeverityNumber.INFO,
  WARN: SeverityNumber.WARN,
  ERROR: SeverityNumber.ERROR,
};

export function logsRequest(
  source: Source,
  entries: LogEntry[],
): TelemetryRequest {
  if (entries.length === 0)
    throw new Error("no entries: a logs request needs at least one");

  const collected = new InMemoryLogRecordExporter();
  const provider = new LoggerProvider({
    resource: resourceOf(source),
    processors: [new SimpleLogRecordProcessor({ exporter: collected })],
  });
  const logger = provider.getLogger(source.scope ?? source.service);
  for (const { severity, severityText, body, attributes, time } of entries) {
    logger.emit({
      severityText: severityText ?? severity,
      severityNumber: NUMBER[severity],
      body,
      attributes,
      timestamp: time,
    });
  }

  const records = collected.getFinishedLogRecords();
  if (records.length !== entries.length) {
    throw new Error(
      `the SDK kept ${records.length} of ${entries.length} entries`,
    );
  }
  const body = JsonLogsSerializer.serializeRequest(records);
  if (body === undefined)
    throw new Error("the SDK could not encode the entries");
  return { signal: "logs", body, items: entries.length };
}
