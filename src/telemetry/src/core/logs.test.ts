import { describe, expect, it } from "vitest";
import { logsRequest } from "./logs.ts";

type Sent = {
  resourceLogs: {
    resource: { attributes: { key: string; value: Record<string, unknown> }[] };
    scopeLogs: {
      scope: { name: string };
      logRecords: Record<string, unknown>[];
    }[];
  }[];
};

const flat = (attributes: unknown): Record<string, unknown> =>
  Object.fromEntries(
    (attributes as { key: string; value: Record<string, unknown> }[]).map(
      ({ key, value }) => [key, Object.values(value)[0]],
    ),
  );

const source = {
  service: "engine-facts",
  host: "box",
  scope: "box.engine.facts",
};

describe("logsRequest", () => {
  it("sends each entry as a log record under the source's resource and scope", () => {
    const request = logsRequest(source, [
      {
        severity: "INFO",
        body: "text: a -> b",
        attributes: { event: "engine-changed", tenant: "text" },
      },
      { severity: "WARN", body: "embed: gone" },
    ]);
    const payload = JSON.parse(new TextDecoder().decode(request.body)) as Sent;
    const records = payload.resourceLogs[0]!.scopeLogs[0]!.logRecords;

    expect(request.signal).toBe("logs");
    expect(request.items).toBe(2);
    expect(flat(payload.resourceLogs[0]!.resource.attributes)).toEqual({
      "service.name": "engine-facts",
      "host.name": "box",
    });
    expect(payload.resourceLogs[0]!.scopeLogs[0]!.scope.name).toBe(
      "box.engine.facts",
    );
    expect(
      records.map((record) => [
        record.severityText,
        record.severityNumber,
        record.body,
      ]),
    ).toEqual([
      ["INFO", 9, { stringValue: "text: a -> b" }],
      ["WARN", 13, { stringValue: "embed: gone" }],
    ]);
    expect(flat(records[0]!.attributes)).toEqual({
      event: "engine-changed",
      tenant: "text",
    });
  });

  it("stamps the time the caller gives, as a string of nanoseconds", () => {
    const request = logsRequest(source, [
      {
        severity: "INFO",
        body: "then",
        time: new Date("2026-12-16T12:00:00.250Z"),
      },
    ]);
    const payload = JSON.parse(new TextDecoder().decode(request.body)) as Sent;

    expect(
      payload.resourceLogs[0]!.scopeLogs[0]!.logRecords[0]!.timeUnixNano,
    ).toBe("1797422400250000000");
  });

  it("carries the source's own word for a severity beside the level it maps to", () => {
    // A modem says Critical and Notice. The level is ours; the word is theirs.
    const request = logsRequest(source, [
      {
        severity: "ERROR",
        severityText: "Critical",
        body: "No Ranging Response received - T3 time-out",
      },
      {
        severity: "INFO",
        severityText: "Notice",
        body: "CM-STATUS message sent",
      },
    ]);
    const payload = JSON.parse(new TextDecoder().decode(request.body)) as Sent;
    const records = payload.resourceLogs[0]!.scopeLogs[0]!.logRecords;

    expect(
      records.map((record) => [record.severityText, record.severityNumber]),
    ).toEqual([
      ["Critical", 17],
      ["Notice", 9],
    ]);
  });

  it("refuses to build a request with no entries", () => {
    expect(() => logsRequest(source, [])).toThrow(/no entries/);
  });
});
