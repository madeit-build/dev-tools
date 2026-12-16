// Measurements as one OTLP metrics request. The OpenTelemetry SDK aggregates
// and encodes; this file only hands it the points and refuses the inputs it
// would change without saying so.
import { ValueType } from "@opentelemetry/api";
import { JsonMetricsSerializer } from "@opentelemetry/otlp-transformer";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import type { Attributes, Source, TelemetryRequest } from "./request.ts";
import { resourceOf } from "./resource.ts";

export type { Attributes, Source, TelemetryRequest } from "./request.ts";

export type Point = { value: number; attributes?: Attributes };

// A gauge is a reading. A counter is a total that only grows, read from its
// owner: pass the total, not the change since last time.
export type Measurement = {
  name: string;
  kind: "gauge" | "counter";
  unit?: string;
  description?: string;
  points: Point[];
};

// The SDK folds every set of attributes past its limit into one overflow
// point. 2000 is its default limit and it keeps one slot for the overflow.
export const MOST_POINTS = 1999;

class OnDemand extends MetricReader {
  protected override async onForceFlush(): Promise<void> {}
  protected override async onShutdown(): Promise<void> {}
}

const seriesKey = (attributes: Attributes = {}): string =>
  JSON.stringify(
    Object.entries(attributes).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );

// The SDK keeps one point per series and one instrument per name, so a
// duplicate would vanish from the request instead of failing it.
function refuseWhatTheSdkWouldDrop(measurements: Measurement[]): void {
  const names = new Set<string>();
  for (const { name, points } of measurements) {
    if (names.has(name))
      throw new Error(
        `${name} is given twice; send each metric once with all of its points`,
      );
    names.add(name);
    if (points.length > MOST_POINTS) {
      throw new Error(
        `${name} has ${points.length} points; one metric carries at most ${MOST_POINTS}`,
      );
    }
    const series = new Set<string>();
    for (const point of points) {
      if (!Number.isFinite(point.value))
        throw new Error(`${name} has a value that is not a finite number`);
      const key = seriesKey(point.attributes);
      if (series.has(key))
        throw new Error(
          `${name} has two points with the same attributes: ${key}`,
        );
      series.add(key);
    }
  }
}

export async function metricsRequest(
  source: Source,
  measurements: Measurement[],
): Promise<TelemetryRequest> {
  refuseWhatTheSdkWouldDrop(measurements);

  const reader = new OnDemand();
  const provider = new MeterProvider({
    resource: resourceOf(source),
    readers: [reader],
  });
  const meter = provider.getMeter(source.scope ?? source.service);
  try {
    for (const { name, kind, unit, description, points } of measurements) {
      const options = { unit, description };
      const instrument =
        kind === "counter"
          ? meter.createObservableCounter(name, {
              ...options,
              valueType: ValueType.INT,
            })
          : meter.createObservableGauge(name, {
              ...options,
              valueType: ValueType.DOUBLE,
            });
      instrument.addCallback((result) => {
        for (const point of points)
          result.observe(point.value, point.attributes);
      });
    }

    const { resourceMetrics, errors } = await reader.collect();
    if (errors.length > 0)
      throw new Error(
        `the SDK could not collect the measurements: ${String(errors[0])}`,
      );
    const body = JsonMetricsSerializer.serializeRequest(resourceMetrics);
    if (body === undefined)
      throw new Error("the SDK could not encode the measurements");

    const items = measurements.reduce(
      (count, { points }) => count + points.length,
      0,
    );
    return { signal: "metrics", body, items };
  } finally {
    await provider.shutdown();
  }
}
