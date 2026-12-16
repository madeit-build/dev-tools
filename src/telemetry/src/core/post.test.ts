import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { metricsRequest } from "./metrics.ts";
import { post, type Send } from "./post.ts";
import type { TelemetryRequest } from "./request.ts";

type Answer = { status?: number; body?: string; error?: string };
type Case = {
  name: string;
  answers: Answer[];
  expect: {
    outcome: string;
    attempts: number;
    rejected: number;
    message?: string;
  };
};

const schemaDir = new URL("../../schema/", import.meta.url);
const { cases } = JSON.parse(
  readFileSync(new URL("post-cases.json", schemaDir), "utf8"),
) as { cases: Case[] };
const validate = new Ajv2020().compile(
  JSON.parse(
    readFileSync(new URL("madeit-telemetry-post-v1.json", schemaDir), "utf8"),
  ),
);

const request: TelemetryRequest = {
  signal: "metrics",
  body: new TextEncoder().encode("{}"),
  items: 1,
};
const noWait = async (): Promise<void> => {};

function answering(answers: Answer[]): { send: Send; urls: string[] } {
  const urls: string[] = [];
  let next = 0;
  const send: Send = async (url) => {
    urls.push(url);
    const answer = answers[next++];
    if (answer === undefined) throw new Error("the test ran out of answers");
    if (answer.error !== undefined)
      throw Object.assign(new Error("fetch failed"), {
        cause: { code: answer.error },
      });
    return {
      status: answer.status ?? 0,
      body: new TextEncoder().encode(answer.body ?? ""),
    };
  };
  return { send, urls };
}

describe("post, against the cases file", () => {
  it.each(cases)("$name", async ({ answers, expect: expected }) => {
    const { send } = answering(answers);
    const result = await post(request, "http://collector.test:4318", {
      send,
      sleep: noWait,
    });

    expect(result.outcome).toBe(expected.outcome);
    expect(result.attempts).toHaveLength(expected.attempts);
    expect(result.rejected).toBe(expected.rejected);
    if (expected.message !== undefined)
      expect(result.message).toBe(expected.message);
    expect(validate(result), JSON.stringify(validate.errors)).toBe(true);
  });
});

describe("post", () => {
  it("posts metrics to /v1/metrics and logs to /v1/logs", async () => {
    const metrics = answering([{ status: 200 }]);
    await post(request, "http://collector.test:4318", {
      send: metrics.send,
      sleep: noWait,
    });
    const logs = answering([{ status: 200 }]);
    await post({ ...request, signal: "logs" }, "http://collector.test:4318/", {
      send: logs.send,
      sleep: noWait,
    });

    expect(metrics.urls).toEqual(["http://collector.test:4318/v1/metrics"]);
    expect(logs.urls).toEqual(["http://collector.test:4318/v1/logs"]);
  });

  it("counts rejected log records on a logs request", async () => {
    const { send } = answering([
      { status: 200, body: '{"partialSuccess":{"rejectedLogRecords":"2"}}' },
    ]);
    const result = await post(
      { ...request, signal: "logs" },
      "http://collector.test:4318",
      { send, sleep: noWait },
    );

    expect(result.outcome).toBe("partial");
    expect(result.rejected).toBe(2);
  });

  it.each([
    "[]",
    '"ok"',
    "7",
    '{"partialSuccess":{"rejectedDataPoints":"lots"}}',
  ])("does not recognize %s as an OTLP response", async (body) => {
    const { send } = answering([{ status: 200, body }]);
    const result = await post(request, "http://collector.test:4318", {
      send,
      sleep: noWait,
    });

    expect(result.outcome).toBe("unrecognized");
  });

  it("names the last answer in the reason", async () => {
    const { send } = answering([{ status: 503 }, { error: "ECONNREFUSED" }]);
    const result = await post(request, "http://collector.test:4318", {
      send,
      sleep: noWait,
      attempts: 2,
    });

    expect(result.outcome).toBe("exhausted");
    expect(result.reason).toContain("ECONNREFUSED");
    expect(
      result.attempts.map((attempt) => attempt.status ?? attempt.error),
    ).toEqual([503, "ECONNREFUSED"]);
  });

  it("pauses between attempts and not after the last", async () => {
    const pauses: number[] = [];
    const { send } = answering([
      { status: 503 },
      { status: 503 },
      { status: 503 },
    ]);
    await post(request, "http://collector.test:4318", {
      send,
      attempts: 3,
      pauseMs: 250,
      sleep: async (ms) => {
        pauses.push(ms);
      },
    });

    expect(pauses).toEqual([250, 250]);
  });

  it("stops without posting when the signal is already aborted", async () => {
    const { send, urls } = answering([{ status: 200 }]);
    const result = await post(request, "http://collector.test:4318", {
      send,
      sleep: noWait,
      signal: AbortSignal.abort(),
    });

    expect(result.outcome).toBe("stopped");
    expect(urls).toEqual([]);
  });

  it("stops between attempts when the signal aborts during the pause", async () => {
    const stop = new AbortController();
    const { send, urls } = answering([{ status: 503 }, { status: 200 }]);
    const result = await post(request, "http://collector.test:4318", {
      send,
      signal: stop.signal,
      sleep: async () => {
        stop.abort();
      },
    });

    expect(result.outcome).toBe("stopped");
    expect(urls).toHaveLength(1);
  });

  it("gives each attempt its own time limit", async () => {
    const hangs: Send = (_url, _body, _headers, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      });
    const result = await post(request, "http://collector.test:4318", {
      send: hangs,
      sleep: noWait,
      attempts: 2,
      attemptMs: 20,
    });

    expect(result.outcome).toBe("exhausted");
    expect(result.attempts).toHaveLength(2);
  });

  it("sends the caller's headers and never returns them", async () => {
    const seen: Record<string, string>[] = [];
    const send: Send = async (_url, _body, headers) => {
      seen.push(headers);
      return { status: 401, body: new TextEncoder().encode("who are you") };
    };
    const result = await post(request, "http://collector.test:4318", {
      send,
      sleep: noWait,
      headers: { Authorization: "Bearer s3cret-value" },
    });

    expect(seen[0]?.Authorization).toBe("Bearer s3cret-value");
    expect(seen[0]?.["Content-Type"]).toBe("application/json");
    expect(JSON.stringify(result)).not.toContain("s3cret-value");
  });

  it.each([
    [
      "a user and password",
      "http://user:hunter2@collector.test:4318",
      /credentials/,
    ],
    ["a query", "http://collector.test:4318/?token=hunter2", /query/],
    ["a fragment", "http://collector.test:4318/#hunter2", /query/],
    [
      "no scheme, which parses as one",
      "user:hunter2@collector.test:4318",
      /http/,
    ],
    ["another scheme", "ftp://collector.test/hunter2", /http/],
    ["text that is not a URL", "hunter2 is not a url", /not a URL/],
  ])(
    "refuses an endpoint with %s, without repeating it",
    async (_what, endpoint, why) => {
      const { send, urls } = answering([{ status: 200 }]);
      const refusal = await post(request, endpoint, {
        send,
        sleep: noWait,
      }).then(
        () => "posted",
        (error: unknown) =>
          error instanceof Error ? error.message : String(error),
      );

      expect(refusal).toMatch(why);
      expect(refusal).not.toContain("hunter2");
      expect(urls).toEqual([]);
    },
  );

  it("posts under a path the endpoint already has", async () => {
    const { send, urls } = answering([{ status: 200 }]);
    await post(request, "https://collector.test/otlp/", {
      send,
      sleep: noWait,
    });

    expect(urls).toEqual(["https://collector.test/otlp/v1/metrics"]);
  });

  it("delivers a real request to a real listener", async () => {
    const { createServer } = await import("node:http");
    const received: { url?: string; type?: string; body: string }[] = [];
    const server = createServer((incoming, response) => {
      let body = "";
      incoming.on("data", (chunk: Buffer) => {
        body += chunk.toString();
      });
      incoming.on("end", () => {
        received.push({
          url: incoming.url,
          type: incoming.headers["content-type"],
          body,
        });
        response.writeHead(200, { "Content-Type": "application/json" })
                .end('{"partialSuccess":{}}');
      });
    });
    await new Promise<void>((listening) =>
      server.listen(0, "127.0.0.1", listening),
    );
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("no port");

    try {
      const real = await metricsRequest(
        { service: "net-health", host: "vik" },
        [
          {
            name: "net.check",
            kind: "gauge",
            points: [{ value: 1, attributes: { section: "dns" } }],
          },
        ],
      );
      const result = await post(real, `http://127.0.0.1:${address.port}`);

      expect(result.outcome).toBe("accepted");
      expect(received[0]?.url).toBe("/v1/metrics");
      expect(received[0]?.type).toBe("application/json");
      expect(
        JSON.parse(received[0]?.body ?? "").resourceMetrics[0].scopeMetrics[0]
          .metrics[0].name,
      ).toBe("net.check");
    } finally {
      await new Promise((closed) => server.close(closed));
    }
  });
});
