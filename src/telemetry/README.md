# `@madeit-build/telemetry`

Telemetry answers "did the collector take it": it encodes measurements and log
records as OTLP, posts them to a collector, and returns what the collector said.

The OpenTelemetry SDK does the encoding. This package owns the post: the retry
window, the deadline, and how the collector's answer is read. The reasons are in
[`docs/adrs/2026-12-16-telemetry-the-sdk-encodes-and-we-post.md`](../../docs/adrs/2026-12-16-telemetry-the-sdk-encodes-and-we-post.md).

## Usage

```ts
import { metricsRequest } from "@madeit-build/telemetry/metrics";
import { post } from "@madeit-build/telemetry/post";

const request = await metricsRequest({ service: "net-health", host: "vik" }, [
  {
    name: "net.check",
    kind: "gauge",
    points: [{ value: 1, attributes: { section: "dns", name: "resolves" } }],
  },
]);

const result = await post(request, "http://127.0.0.1:4318", {
  signal: deadline,
});
if (result.outcome !== "accepted") console.error(result.reason);
```

Log records go the same way:

```ts
import { logsRequest } from "@madeit-build/telemetry/logs";

const request = logsRequest({ service: "engine-facts", host: "box" }, [
  {
    severity: "INFO",
    body: "text: a -> b",
    attributes: { event: "engine-changed" },
  },
]);
```

`severity` is one of `DEBUG`, `INFO`, `WARN`, `ERROR` and sets the record's
severity number. A source with its own words for severity (a modem that says
`Critical` and `Notice`) passes the word as `severityText`, and the record
carries both.

### Measurements

| Kind      | Sent as                                | Pass                                      |
| --------- | -------------------------------------- | ----------------------------------------- |
| `gauge`   | a gauge of doubles                     | the reading                               |
| `counter` | a cumulative monotonic sum of integers | the running total as its owner reports it |

`metricsRequest` throws on input the SDK would change without saying so: a
metric named twice, two points with the same attributes, a value that is not a
finite number, or more than 1,999 points in one metric (past that the SDK folds
points into a single overflow point).

Every point is stamped with the time of the call. A caller cannot set it.

### What `post` returns

`post` does not throw for anything the network or the collector does. It
returns the outcome, one line saying why, and every attempt it made. The shape
is `schema/madeit-telemetry-post-v1.json`.

| Outcome        | Meaning                                                            | Retried |
| -------------- | ------------------------------------------------------------------ | ------- |
| `accepted`     | a 2xx, nothing rejected                                            |         |
| `partial`      | a 2xx, and the collector rejected `rejected` items                 | no      |
| `unrecognized` | a 2xx whose body is not an OTLP response: something else answered  | no      |
| `refused`      | a status a retry will not change (4xx other than 408 and 429)      | no      |
| `exhausted`    | every attempt failed on 408, 429, 5xx, a timeout, or no connection | yes     |
| `stopped`      | the caller's `signal` aborted first                                |         |

Whether `partial` or `unrecognized` counts as delivered is the caller's rule. A
periodic gauge can shrug at a partial. A marker that is sent once must not: it
should move its own state only on `accepted`.

Defaults: 7 attempts, 3 seconds apart, 10 seconds each. A deploy restarts the
collector and its container is up before it listens; those numbers ride that
out. `Retry-After` is not read.

`schema/post-cases.json` is the table of answers and outcomes. The tests run it,
and a port to another language is not done until it passes the same table.

`post` throws for one thing, a mistake in the call: an endpoint that is not an
`http` or `https` URL, or one that carries a user, a password, a query or a
fragment. The error never repeats the endpoint.

## Dependencies

**Open**, in the terms of the shared-package ADR: the tree is nine packages,
all `@opentelemetry/*`, with no native modules and no install scripts. A
hot-path consumer that only accepts dependency-free leaves cannot take this
package, which is why it is not part of `@madeit-build/log`.

| Dependency                        | Why                                                                   |
| --------------------------------- | --------------------------------------------------------------------- |
| `@opentelemetry/sdk-metrics`      | instruments and aggregation, so a gauge and a sum mean what OTLP says |
| `@opentelemetry/sdk-logs`         | log records                                                           |
| `@opentelemetry/otlp-transformer` | the OTLP/JSON encoding of both                                        |
| `@opentelemetry/resources`        | the resource every request carries                                    |
| `@opentelemetry/api`, `api-logs`  | the value and severity types the SDKs take                            |

All six are pinned to exact versions. `otlp-transformer` is a 0.x package and
says it is experimental; the tests here run in every consumer's build and are
what catches a release that changes it.

No type from any of them appears in this package's declarations, so a consumer
type-checks against plain objects.

## Security

**Reads:** the measurements and entries it is handed, and the collector's
response. No files, no environment variables.

**Executes:** nothing. It makes HTTP requests to the one endpoint it is given.

**Never emits:** header values or the endpoint. `headers` is where a caller
puts a credential, and nothing from it is copied into the result. An endpoint
that could hold one (a user, a password, a query, a fragment, or anything that
is not `http` or `https`) is refused before any request, with an error that
does not quote it, because the result's reason and attempts are meant to be
logged. The collector's own error message is returned, cut to 300 characters.

**Who the caller is, what proves it, what they may do:** this package has no
identity of its own. The caller is whoever can reach the collector; proof is
whatever the caller puts in `headers`, or the network path when the collector
listens on loopback or a private network and asks for none; what a caller may
do is decided by the collector. A source's `service` and `host` are claims, not
proof: a collector that needs to trust them must check them itself.

## Consumers

box.provisioning builds this package from this repo's source at the commit its
flake pins, and runs these tests in that build. It runs under Bun there, so the
package uses nothing that only Node has.
