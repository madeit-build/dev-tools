# Telemetry: the SDK encodes, we post

**Status:** accepted
**Date:** 2026-12-16

## Context

The fleet's exporters were bash: `jq` built OTLP/JSON by hand and `curl` posted
it. box.provisioning is moving that logic to TypeScript, and the first port
(the doctor's health export) carried the hand-built encoder across unchanged.

That broke a standing rule: we do not own implementations of general-purpose
specs, and OTLP is one. In bash there was no library to reach for. In
TypeScript there is the OpenTelemetry JS SDK.

The exporters need four things from whatever sends their data:

1. **A true answer.** The doctor's unit fails when its post fails. The
   engine-facts exporter sends each change marker once and moves its state only
   after the collector accepts it, so a post wrongly counted as delivered loses
   the marker for good.
2. **A partial acceptance it can see.** A collector can answer 200 and reject
   some items. Engine-facts refuses those.
3. **A retry window of about 40 seconds.** A deploy restarts the collector,
   and its container is up before it listens. On 2026-12-16 that race failed
   vik's export on the first run after a deploy.
4. **Cancellation.** One deadline covers a whole doctor run, and the post has
   to stop when it passes.

## What was measured

A spike on 2026-12-16 ran the SDK under Bun 1.4.4 against a stand-in collector
that could accept, refuse, stall, or partially accept. Versions:
`sdk-metrics` 3.2.0, `sdk-logs` 3.2.0, `exporter-metrics-otlp-http` and
`exporter-logs-otlp-http` 0.303.0, `otlp-transformer` 0.303.0.

- The SDK runs under Bun. Twelve packages, all `@opentelemetry/*`, about 20 MB,
  no native modules, no install scripts. It installs with a frozen lockfile and
  scripts disabled.
- **`MeterProvider.forceFlush()` resolved as success for a 400, a 503, and a
  refused connection.** The failure reached only the SDK's internal logger.
- Calling the exporter's `export()` directly returned a real result: code 0 for
  success, code 1 with the HTTP status for a 400.
- **A partial acceptance came back as code 0**, with a warning to the internal
  logger and nothing in the result.
- A 503 was retried 5 times over about 8 seconds, a refused connection for
  about 9, and neither number is an option.
- The exporter takes a timeout and no abort signal.
- `otlp-transformer` exports its encoders on their own.
  `JsonMetricsSerializer.serializeRequest` turned the SDK's collected metrics
  into the request bytes with no exporter involved.
- The transformer's `deserializeResponse` is `JSON.parse` with a catch that
  returns `{}`. A body it cannot parse decodes to an empty response, which is
  indistinguishable from full acceptance.
- Past 1,999 sets of attributes on one instrument, the SDK folds further points
  into one point marked `otel.metric.overflow`. 1,999 points came back as
  1,999; 2,001 came back as 2,000 with one of them the overflow.
- The SDK writes an integer sum's `asInt` as a JSON number. The bash encoder
  wrote a string. OTLP/JSON follows proto3 JSON, where a reader accepts both.
- OpenTelemetry Collector 0.155.0, run locally with a debug exporter, accepted
  what this package posts: the gauges, a counter (read as a monotonic
  cumulative sum with the value sent), and a log record with the timestamp
  given. It answered 400 to a malformed body, which `post` reported as
  `refused`.

## Decision

### 1. The SDK owns the encoding

Instruments, aggregation, resources, and the OTLP/JSON request body come from
the OpenTelemetry SDK and `otlp-transformer`. `@madeit-build/telemetry` hands
the SDK plain points through observable instruments, collects once, and
serializes. It builds no OTLP by hand.

### 2. We own the post

One `fetch` per attempt, written here, with the retry window, the per-attempt
limit, and the caller's abort signal as options. This is policy about our
collector and our deploys, which is ours to keep. The SDK's exporter fails
needs 1 through 4 above and has no option that fixes any of them.

### 3. We read the collector's response

The response is one optional object with a count and a message. The package
parses it and reports `accepted`, `partial`, or `unrecognized`. The SDK's
decoder cannot tell the last from the first.

### 4. The package refuses what the SDK would drop

A metric named twice, two points with the same attributes, and more than 1,999
points in a metric all throw before anything is encoded. Each is a case where
the SDK sends less than it was given and reports nothing.

### 5. TypeScript that sends OTLP uses this package

A new exporter in TypeScript does not build OTLP itself and does not use the
SDK's exporters. Bash exporters that only call the shared `curl` wrapper stay
as they are until someone has a reason to touch them.

## Consequences

### Gained

- The encoding rules that corrupt data without an error (an int64 as a string,
  a double as a number, attribute value types) are no longer ours to get right.
- One place holds the retry window and the reading of the collector's answer,
  with a cases file a port has to pass.
- A caller that must not lose data can tell `accepted` from everything else.

### Paid

- A nine-package tree in every consumer (the spike's twelve, less the
  exporters this package does not use). The package is **open** under the
  shared-package ADR and cannot be used on hookd's hot path.
- `otlp-transformer` is 0.x and labeled experimental. It is pinned exactly, and
  an upgrade is a deliberate change that the tests have to pass.
- Payloads are not byte-identical to what bash sent. The SDK adds
  `startTimeUnixNano`, stamps the real time instead of whole seconds, and omits
  an empty `unit`. Metric names, attributes, and values are the same.
- A caller cannot set a metric point's timestamp. The SDK stamps collection
  time.
- A counter's start time is the time of the call, so every run of a
  short-lived exporter reports a new one. Whether our Prometheus reads that as
  a reset was not checked. The first exporter to ship a counter has to check
  it.

## Alternatives considered

**Keep the hand-built encoder.** About 60 lines, byte-identical to bash, no
dependencies. Rejected: it is an implementation of a general-purpose spec, and
its two worst rules fail silently.

**The SDK end to end: providers, `forceFlush`, its exporters.** The least code
here. Rejected on the measurements: a failed post reports success.

**The SDK's exporters, called directly.** Returns real status codes. Rejected:
a partial acceptance still reads as success, the retry window is 8 seconds and
fixed, and there is no cancellation.

**Hand-build the SDK's `ResourceMetrics` object and serialize it.** Would let a
caller set timestamps. Rejected: it couples us to an internal data shape of a
0.x package, where instruments and `collect()` are the SDK's public surface.

**Put this in `@madeit-build/log`.** Rejected by the shared-package ADR: log is
shallow because hookd depends on it, and this needs a tree.

**Keep it inside box.provisioning.** Every sender today lives there. Rejected:
the fleet already takes shared TypeScript from this repo, the package ADR's
checklist (contract as data, evidence returned, security stated) is the bar
this code should meet anyway, and a second repo that wants to send a metric
should not have to copy it.
