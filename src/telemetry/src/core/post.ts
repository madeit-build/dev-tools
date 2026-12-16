// The post, and what the collector said about it. The retry window, the
// deadline and the reading of the answer are ours; the SDK's own exporter
// reports success for a refused post and cannot be cancelled (see the ADR).
import { setTimeout as wait } from "node:timers/promises";
import type { TelemetryRequest } from "./request.ts";

export type { TelemetryRequest } from "./request.ts";

export type Send = (
  url: string,
  body: Uint8Array,
  headers: Record<string, string>,
  signal: AbortSignal,
) => Promise<{ status: number; body: Uint8Array }>;

// accepted: the collector took all of it.
// partial: it answered 2xx and rejected some items.
// unrecognized: a 2xx whose body is not an OTLP response, so something else answered.
// refused: a status that a retry will not change.
// exhausted: every attempt failed in a way a retry might have fixed.
// stopped: the caller's signal aborted first.
export type Outcome =
  "accepted" | "partial" | "unrecognized" | "refused" | "exhausted" | "stopped";

export type Attempt = { status?: number; error?: string; ms: number };

export type PostResult = {
  outcome: Outcome;
  reason: string;
  attempts: Attempt[];
  rejected: number;
  message: string;
};

// A deploy restarts the collector, and its container is up before it
// listens. Seven attempts three seconds apart ride that out.
export type PostOptions = {
  signal?: AbortSignal;
  attempts?: number;
  pauseMs?: number;
  attemptMs?: number;
  headers?: Record<string, string>;
  send?: Send;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
};

const MESSAGE_LIMIT = 300;

const overHttp: Send = async (url, body, headers, signal) => {
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: new TextDecoder().decode(body),
    signal,
  });
  return {
    status: response.status,
    body: new Uint8Array(await response.arrayBuffer()),
  };
};

const untilAborted = async (ms: number, signal: AbortSignal): Promise<void> => {
  await wait(ms, undefined, { signal });
};

const worthAnotherTry = (status: number): boolean =>
  status === 408 || status === 429 || status >= 500;

// The reason and every attempt go back to the caller, who logs them, so an
// endpoint that could hold a secret is refused and never quoted. The URL
// parser's own error is not passed on: some runtimes put the input in it.
function target(endpoint: string, signal: TelemetryRequest["signal"]): string {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("the endpoint is not a URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("the endpoint must be an http or https URL");
  }
  if (url.username !== "" || url.password !== "") {
    throw new Error(
      "the endpoint carries credentials; pass them as headers instead",
    );
  }
  if (url.search !== "" || url.hash !== "") {
    throw new Error(
      "the endpoint carries a query or fragment; pass credentials as headers instead",
    );
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}/v1/${signal}`;
}

function whatWentWrong(error: unknown, attemptMs: number): string {
  if (!(error instanceof Error)) return String(error);
  if (error.name === "TimeoutError") return `no answer within ${attemptMs} ms`;
  const code = (error.cause as { code?: unknown } | undefined)?.code
               ?? (error as { code?: unknown }).code;
  return typeof code === "string" ? code : error.message;
}

type Reading = { recognized: boolean; rejected: number; message: string };

const UNRECOGNIZED: Reading = { recognized: false, rejected: 0, message: "" };
const REJECTED_FIELD = {
  metrics: "rejectedDataPoints",
  logs: "rejectedLogRecords",
} as const;

// Read here, not by the SDK: its decoder turns a body it cannot parse into an
// empty response, which reads as "accepted" when a login page answered 200.
function read(signal: TelemetryRequest["signal"], body: Uint8Array): Reading {
  const text = new TextDecoder().decode(body).trim();
  if (text === "") return { recognized: true, rejected: 0, message: "" };

  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    return UNRECOGNIZED;
  }
  if (typeof answer !== "object" || answer === null || Array.isArray(answer))
    return UNRECOGNIZED;

  const partial = (answer as { partialSuccess?: Record<string, unknown> }).partialSuccess
                  ?? {};
  // An int64 arrives as a string in OTLP/JSON, and some collectors send a number.
  const rejected = Number(partial[REJECTED_FIELD[signal]] ?? 0);
  if (!Number.isInteger(rejected) || rejected < 0) return UNRECOGNIZED;
  return {
    recognized: true,
    rejected,
    message: String(partial.errorMessage ?? "").slice(0, MESSAGE_LIMIT),
  };
}

export async function post(
  request: TelemetryRequest,
  endpoint: string,
  options: PostOptions = {},
): Promise<PostResult> {
  const {
    attempts: most = 7,
    pauseMs = 3_000,
    attemptMs = 10_000,
    send = overHttp,
    sleep = untilAborted,
  } = options;
  const stopped = options.signal ?? new AbortController().signal;
  const url = target(endpoint, request.signal);
  const headers = { ...options.headers, "Content-Type": "application/json" };

  const attempts: Attempt[] = [];
  let last = "no attempt was made";
  const done = (
    outcome: Outcome,
    reason: string,
    reading?: Reading,
  ): PostResult => ({
    outcome,
    reason,
    attempts,
    rejected: reading?.rejected ?? 0,
    message: reading?.message ?? "",
  });

  for (let attempt = 1; attempt <= most; attempt++) {
    if (stopped.aborted)
      return done("stopped", `stopped before the collector answered (${last})`);

    const started = performance.now();
    const took = (): number => Math.round(performance.now() - started);
    try {
      const answer = await send(
        url,
        request.body,
        headers,
        AbortSignal.any([stopped, AbortSignal.timeout(attemptMs)]),
      );
      attempts.push({ status: answer.status, ms: took() });
      last = `the collector answered ${answer.status}`;

      if (answer.status >= 200 && answer.status < 300) {
        const reading = read(request.signal, answer.body);
        if (!reading.recognized)
          return done(
            "unrecognized",
            `${last} with a body that is not an OTLP response`,
          );
        if (reading.rejected === 0)
          return done(
            "accepted",
            `the collector accepted all ${request.items}`,
            reading,
          );
        return done(
          "partial",
          `the collector rejected ${reading.rejected} of ${request.items}${reading.message === "" ? "" : `: ${reading.message}`}`,
          reading,
        );
      }
      if (!worthAnotherTry(answer.status)) return done("refused", last);
    } catch (error) {
      if (stopped.aborted)
        return done(
          "stopped",
          `stopped before the collector answered (${last})`,
        );
      last = whatWentWrong(error, attemptMs);
      attempts.push({ error: last, ms: took() });
    }

    if (attempt < most) {
      try {
        await sleep(pauseMs, stopped);
      } catch {
        return done(
          "stopped",
          `stopped before the collector answered (${last})`,
        );
      }
    }
  }
  return done(
    "exhausted",
    `no attempt reached the collector; the last one: ${last}`,
  );
}
