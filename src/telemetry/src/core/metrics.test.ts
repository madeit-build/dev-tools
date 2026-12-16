import { describe, expect, it } from "vitest";
import { metricsRequest, type Measurement, type Source } from "./metrics.ts";

const source: Source = { service: "net-health", host: "vik" };

type Sent = {
  resourceMetrics: {
    resource: { attributes: { key: string; value: Record<string, unknown> }[] };
    scopeMetrics: {
      scope: { name: string };
      metrics: {
        name: string;
        unit?: string;
        gauge?: { dataPoints: Record<string, unknown>[] };
        sum?: {
          isMonotonic: boolean;
          aggregationTemporality: number;
          dataPoints: Record<string, unknown>[];
        };
      }[];
    }[];
  }[];
};

async function sent(measurements: Measurement[], from = source): Promise<Sent> {
  const request = await metricsRequest(from, measurements);
  return JSON.parse(new TextDecoder().decode(request.body)) as Sent;
}

const flat = (attributes: unknown): Record<string, unknown> =>
  Object.fromEntries(
    (attributes as { key: string; value: Record<string, unknown> }[]).map(
      ({ key, value }) => [key, Object.values(value)[0]],
    ),
  );

describe("metricsRequest", () => {
  it("names the service and host on the resource, and the service as the scope", async () => {
    const payload = await sent([
      { name: "net.check", kind: "gauge", points: [{ value: 1 }] },
    ]);

    expect(payload.resourceMetrics).toHaveLength(1);
    expect(flat(payload.resourceMetrics[0]!.resource.attributes)).toEqual({
      "service.name": "net-health",
      "host.name": "vik",
    });
    expect(payload.resourceMetrics[0]!.scopeMetrics[0]!.scope.name).toBe(
      "net-health",
    );
  });

  it("carries extra resource attributes and a scope of the caller's choosing", async () => {
    const payload = await sent(
      [{ name: "net.check", kind: "gauge", points: [{ value: 1 }] }],
      {
        service: "wan",
        host: "vik",
        scope: "modem",
        attributes: { "madeit.repo": "box.provisioning" },
      },
    );

    expect(
      flat(payload.resourceMetrics[0]!.resource.attributes)["madeit.repo"],
    ).toBe("box.provisioning");
    expect(payload.resourceMetrics[0]!.scopeMetrics[0]!.scope.name).toBe(
      "modem",
    );
  });

  it("sends a gauge point per set of attributes, values as doubles and times as strings", async () => {
    const payload = await sent([
      {
        name: "net.check",
        kind: "gauge",
        points: [
          { value: 1, attributes: { section: "dns", name: "resolves" } },
          { value: 0.5, attributes: { section: "certs", name: "valid" } },
          { value: 0, attributes: { section: "certs", name: "renews" } },
        ],
      },
    ]);
    const metric = payload.resourceMetrics[0]!.scopeMetrics[0]!.metrics[0]!;
    const points = metric.gauge!.dataPoints;

    expect(metric.name).toBe("net.check");
    expect(
      points.map((point) => [flat(point.attributes), point.asDouble]),
    ).toEqual([
      [{ section: "dns", name: "resolves" }, 1],
      [{ section: "certs", name: "valid" }, 0.5],
      [{ section: "certs", name: "renews" }, 0],
    ]);
    for (const point of points) expect(point.timeUnixNano).toMatch(/^\d{19}$/);
  });

  it("sends a counter as a cumulative monotonic sum of integers", async () => {
    const payload = await sent([
      {
        name: "modem.codewords.uncorrectable",
        kind: "counter",
        unit: "{codeword}",
        points: [{ value: 1234567, attributes: { channel: "7" } }],
      },
    ]);
    const metric = payload.resourceMetrics[0]!.scopeMetrics[0]!.metrics[0]!;

    expect(metric.unit).toBe("{codeword}");
    expect(metric.sum!.isMonotonic).toBe(true);
    expect(metric.sum!.aggregationTemporality).toBe(2);
    // The SDK writes the int64 as a number; OTLP/JSON readers take either form.
    expect(Number(metric.sum!.dataPoints[0]!.asInt)).toBe(1234567);
    expect(metric.sum!.dataPoints[0]!.asDouble).toBeUndefined();
    expect(flat(metric.sum!.dataPoints[0]!.attributes)).toEqual({
      channel: "7",
    });
  });

  it("keeps several measurements apart, in the order given", async () => {
    const payload = await sent([
      {
        name: "net.check",
        kind: "gauge",
        points: [{ value: 1, attributes: { section: "dns" } }],
      },
      {
        name: "net.check.section",
        kind: "gauge",
        points: [{ value: 1, attributes: { section: "dns" } }],
      },
    ]);

    expect(
      payload.resourceMetrics[0]!.scopeMetrics[0]!.metrics.map(
        (metric) => metric.name,
      ),
    ).toEqual(["net.check", "net.check.section"]);
  });

  it("says how many points it encoded", async () => {
    const request = await metricsRequest(source, [
      {
        name: "a",
        kind: "gauge",
        points: [
          { value: 1, attributes: { n: "1" } },
          { value: 2, attributes: { n: "2" } },
        ],
      },
      { name: "b", kind: "gauge", points: [{ value: 3 }] },
    ]);

    expect(request.signal).toBe("metrics");
    expect(request.items).toBe(3);
  });

  it("refuses two points that would be one series, naming them", async () => {
    await expect(
      metricsRequest(source, [
        {
          name: "net.check",
          kind: "gauge",
          points: [
            { value: 1, attributes: { section: "dns", name: "resolves" } },
            { value: 0, attributes: { name: "resolves", section: "dns" } },
          ],
        },
      ]),
    ).rejects.toThrow(/net\.check.*section.*dns/s);
  });

  it("refuses the same metric name twice", async () => {
    await expect(
      metricsRequest(source, [
        { name: "net.check", kind: "gauge", points: [{ value: 1 }] },
        {
          name: "net.check",
          kind: "gauge",
          points: [{ value: 0, attributes: { a: "b" } }],
        },
      ]),
    ).rejects.toThrow(/net\.check.*twice/);
  });

  it("refuses a value that is not a finite number", async () => {
    await expect(
      metricsRequest(source, [
        { name: "net.check", kind: "gauge", points: [{ value: Number.NaN }] },
      ]),
    ).rejects.toThrow(/net\.check.*finite/);
  });

  it("refuses more points than the SDK keeps apart", async () => {
    const points = Array.from({ length: 2000 }, (_unused, index) => ({
      value: 1,
      attributes: { n: String(index) },
    }));
    await expect(
      metricsRequest(source, [{ name: "many", kind: "gauge", points }]),
    ).rejects.toThrow(/many.*1999/);
  });

  it("keeps every point at the largest count it accepts", async () => {
    const points = Array.from({ length: 1999 }, (_unused, index) => ({
      value: 1,
      attributes: { n: String(index) },
    }));
    const payload = await sent([{ name: "many", kind: "gauge", points }]);
    const sentPoints =
      payload.resourceMetrics[0]!.scopeMetrics[0]!.metrics[0]!.gauge!
        .dataPoints;

    expect(sentPoints).toHaveLength(1999);
    expect(
      sentPoints.some(
        (point) => "otel.metric.overflow" in flat(point.attributes),
      ),
    ).toBe(false);
  });

  it("leaves no state behind between calls", async () => {
    const measurement: Measurement = {
      name: "net.check",
      kind: "gauge",
      points: [{ value: 1 }],
    };
    await sent([measurement]);
    const second = await sent([measurement]);

    expect(second.resourceMetrics[0]!.scopeMetrics[0]!.metrics).toHaveLength(1);
  });
});
