import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { chat, type Caller, type ChatRequest, type Send } from "./chat.ts";

type Answer = { status?: number; body?: string; error?: string };
type Case = {
  name: string;
  answer: Answer;
  expect: Record<string, unknown>;
};

const schemaDir = new URL("../../schema/", import.meta.url);
const { cases } = JSON.parse(
  readFileSync(new URL("chat-cases.json", schemaDir), "utf8"),
) as { cases: Case[] };
const validate = new Ajv2020().compile(
  JSON.parse(
    readFileSync(new URL("madeit-arbiter-chat-v1.json", schemaDir), "utf8"),
  ),
);

const PROMPT_CANARY = "prompt-canary-7f3a";
const ENDPOINT = "http://arbiter.test:11435";
const caller: Caller = { consumer: "docsis-triage", class: "background" };
const request: ChatRequest = {
  model: "qwen3.8-flash-next:IQ4_XS",
  messages: [{ role: "user", content: `say hello ${PROMPT_CANARY}` }],
};

type Sent = {
  url: string;
  body: Uint8Array;
  headers: Record<string, string>;
  signal: AbortSignal;
};

function answering(answer: Answer): { send: Send; sent: Sent[] } {
  const sent: Sent[] = [];
  const send: Send = async (url, body, headers, signal) => {
    sent.push({ url, body, headers, signal });
    if (answer.error === "TimeoutError")
      throw Object.assign(new Error("The operation timed out."), {
        name: "TimeoutError",
      });
    if (answer.error !== undefined)
      throw Object.assign(new Error(`fetch failed for ${url}`), {
        cause: { code: answer.error },
      });
    return {
      status: answer.status ?? 0,
      body: new TextEncoder().encode(answer.body ?? ""),
    };
  };
  return { send, sent };
}

const replying = (content: string): Answer => ({
  status: 200,
  body: JSON.stringify({ choices: [{ message: { content } }] }),
});

describe("chat, against the cases file", () => {
  it.each(cases)("$name", async ({ answer, expect: expected }) => {
    const { send, sent } = answering(answer);
    const result = await chat(ENDPOINT, caller, request, {
      timeoutMs: 1_000,
      send,
    });

    expect(sent.length).toBe(1);
    const { reason, ms, ...rest } = result;
    expect(rest).toEqual(expected);
    expect(reason).not.toBe("");
    expect(ms).toBeGreaterThanOrEqual(0);
    expect(validate(result), JSON.stringify(validate.errors)).toBe(true);
  });

  it("has a case for every outcome an answer can produce", () => {
    const covered = new Set(cases.map((one) => one.expect.outcome));
    expect([...covered].sort()).toEqual([
      "answered",
      "handed-off",
      "refused",
      "timed-out",
      "unreachable",
      "unreadable",
    ]);
  });
});

describe("what chat sends", () => {
  it("posts the smallest request as bytes with its length, to the chat path", async () => {
    const { send, sent } = answering(replying("hi"));
    await chat(ENDPOINT, caller, request, { timeoutMs: 1_000, send });

    const { url, body, headers } = sent[0]!;
    expect(url).toBe("http://arbiter.test:11435/v1/chat/completions");
    expect(headers).toEqual({
      "Content-Type": "application/json",
      "Content-Length": String(body.byteLength),
      "X-Arbiter-Class": "background",
      "X-Arbiter-Consumer": "docsis-triage",
    });
    expect(JSON.parse(new TextDecoder().decode(body))).toEqual({
      model: "qwen3.8-flash-next:IQ4_XS",
      messages: request.messages,
      stream: false,
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it("adds temperature, a token cap and JSON decoding only when asked", async () => {
    const { send, sent } = answering(replying("{}"));
    await chat(
      ENDPOINT,
      { consumer: "side-quest-caretaker", class: "interactive" },
      {
        ...request,
        temperature: 0,
        maxTokens: 8192,
        json: true,
        thinking: true,
      },
      { timeoutMs: 1_000, send },
    );

    expect(sent[0]!.headers["X-Arbiter-Class"]).toBe("interactive");
    expect(sent[0]!.headers["X-Arbiter-Consumer"]).toBe("side-quest-caretaker");
    expect(JSON.parse(new TextDecoder().decode(sent[0]!.body))).toEqual({
      model: "qwen3.8-flash-next:IQ4_XS",
      messages: request.messages,
      temperature: 0,
      stream: false,
      chat_template_kwargs: { enable_thinking: true },
      max_tokens: 8192,
      response_format: { type: "json_object" },
    });
  });

  it("keeps a path on the endpoint and drops trailing slashes", async () => {
    const { send, sent } = answering(replying("hi"));
    await chat("https://box.test/flash-next//", caller, request, {
      timeoutMs: 1_000,
      send,
    });
    expect(sent[0]!.url).toBe(
      "https://box.test/flash-next/v1/chat/completions",
    );
  });

  it("reaches a real server with a Content-Length and no chunking", async () => {
    const seen: { length?: string; encoding?: string; bytes: number }[] = [];
    const server = createServer((incoming, outgoing) => {
      let bytes = 0;
      incoming.on("data", (chunk: Buffer) => (bytes += chunk.byteLength));
      incoming.on("end", () => {
        seen.push({
          length: incoming.headers["content-length"],
          encoding: incoming.headers["transfer-encoding"],
          bytes,
        });
        outgoing.writeHead(200, { "Content-Type": "application/json" });
        outgoing.end(replying("over the wire").body);
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    try {
      const { port } = server.address() as AddressInfo;
      const result = await chat(`http://127.0.0.1:${port}`, caller, request, {
        timeoutMs: 5_000,
      });
      expect(result.outcome).toBe("answered");
      expect(result.outcome === "answered" && result.content).toBe(
        "over the wire",
      );
      expect(seen.length).toBe(1);
      expect(seen[0]!.length).toBe(String(seen[0]!.bytes));
      expect(seen[0]!.encoding).toBe(undefined);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("reports a port nobody listens on as unreachable", async () => {
    const server = createServer();
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as AddressInfo;
    await new Promise((resolve) => server.close(resolve));

    const result = await chat(`http://127.0.0.1:${port}`, caller, request, {
      timeoutMs: 5_000,
    });
    expect(result.outcome).toBe("unreachable");
    expect(validate(result), JSON.stringify(validate.errors)).toBe(true);
  });
});

describe("deadlines and stopping", () => {
  it("gives the request the caller's timeout", async () => {
    const original = AbortSignal.timeout;
    const requested: number[] = [];
    AbortSignal.timeout = (ms: number) => {
      requested.push(ms);
      return original.call(AbortSignal, ms);
    };
    try {
      const { send, sent } = answering(replying("hi"));
      await chat(ENDPOINT, caller, request, { timeoutMs: 90_000, send });
      expect(requested).toEqual([90_000]);
      expect(sent[0]!.signal instanceof AbortSignal).toBe(true);
    } finally {
      AbortSignal.timeout = original;
    }
  });

  it("times out for real when the answer does not come", async () => {
    const send: Send = (_url, _body, _headers, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      });
    const result = await chat(ENDPOINT, caller, request, {
      timeoutMs: 20,
      send,
    });
    expect(result.outcome).toBe("timed-out");
    expect(result.reason).toContain("20 ms");
  });

  it.each([0, -5, Number.NaN])(
    "sends nothing when the time left is %s",
    async (timeoutMs) => {
      const { send, sent } = answering(replying("hi"));
      const result = await chat(ENDPOINT, caller, request, { timeoutMs, send });
      expect(result.outcome).toBe("timed-out");
      expect(sent.length).toBe(0);
      expect(validate(result), JSON.stringify(validate.errors)).toBe(true);
    },
  );

  it("sends nothing when the caller has already stopped", async () => {
    const { send, sent } = answering(replying("hi"));
    const result = await chat(ENDPOINT, caller, request, {
      timeoutMs: 1_000,
      signal: AbortSignal.abort(),
      send,
    });
    expect(result.outcome).toBe("stopped");
    expect(sent.length).toBe(0);
    expect(validate(result), JSON.stringify(validate.errors)).toBe(true);
  });

  it("is stopped, not unreachable, when the caller stops mid-request", async () => {
    const stop = new AbortController();
    const send: Send = (_url, _body, _headers, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
        stop.abort();
      });
    const result = await chat(ENDPOINT, caller, request, {
      timeoutMs: 60_000,
      signal: stop.signal,
      send,
    });
    expect(result.outcome).toBe("stopped");
  });
});

describe("a mistake in the call throws before anything is sent", () => {
  const ENDPOINT_CANARY = "endpoint-canary-51c9";

  it.each([
    ["not a URL", `not a url ${ENDPOINT_CANARY}`, /not a URL/],
    ["another scheme", `ftp://${ENDPOINT_CANARY}.test/`, /http or https/],
    [
      "a user and password",
      `http://user:${ENDPOINT_CANARY}@box.test`,
      /credentials/,
    ],
    ["a query", `http://box.test/?key=${ENDPOINT_CANARY}`, /query or fragment/],
    ["a fragment", `http://box.test/#${ENDPOINT_CANARY}`, /query or fragment/],
  ])(
    "an endpoint with %s, without quoting it",
    async (_name, endpoint, pattern) => {
      const { send, sent } = answering(replying("hi"));
      const error = await chat(endpoint, caller, request, {
        timeoutMs: 1_000,
        send,
      }).catch((thrown: unknown) => thrown);
      expect(error instanceof Error).toBe(true);
      expect((error as Error).message).toMatch(pattern);
      expect((error as Error).message).not.toContain(ENDPOINT_CANARY);
      expect(sent.length).toBe(0);
    },
  );

  it.each([
    "",
    "Docsis-Triage",
    "docsis triage",
    "a".repeat(33),
    "docsis_triage",
  ])("a consumer name the arbiter would not record: %j", async (consumer) => {
    const { send, sent } = answering(replying("hi"));
    await expect(
      chat(ENDPOINT, { consumer, class: "background" }, request, {
        timeoutMs: 1_000,
        send,
      }),
    ).rejects.toThrow(/consumer/);
    expect(sent.length).toBe(0);
  });

  it("an empty model or no messages", async () => {
    const { send, sent } = answering(replying("hi"));
    await expect(
      chat(
        ENDPOINT,
        caller,
        { ...request, model: "" },
        { timeoutMs: 1_000, send },
      ),
    ).rejects.toThrow(/model/);
    await expect(
      chat(
        ENDPOINT,
        caller,
        { ...request, messages: [] },
        { timeoutMs: 1_000, send },
      ),
    ).rejects.toThrow(/message/);
    expect(sent.length).toBe(0);
  });
});

describe("what the reason never carries", () => {
  const REPLY_CANARY = "reply-canary-e02b";
  const leaky: Answer[] = [
    replying(`an answer ${REPLY_CANARY}`),
    { status: 200, body: `<html>${REPLY_CANARY}</html>` },
    {
      status: 200,
      body: JSON.stringify({
        choices: [{ message: { content: 7, note: REPLY_CANARY } }],
      }),
    },
    {
      status: 503,
      body: JSON.stringify({ decision: "refuse-busy", reason: REPLY_CANARY }),
    },
    {
      status: 503,
      body: JSON.stringify({
        decision: REPLY_CANARY.toUpperCase(),
        reason: REPLY_CANARY,
      }),
    },
    { status: 500, body: REPLY_CANARY },
    { error: "TimeoutError" },
    { error: "ECONNREFUSED" },
    { error: `weird code ${REPLY_CANARY}` },
  ];

  it.each(leaky)(
    "the prompt, the reply or the endpoint: %j",
    async (answer) => {
      const { send } = answering(answer);
      const result = await chat(ENDPOINT, caller, request, {
        timeoutMs: 1_000,
        send,
      });
      for (const secret of [
        PROMPT_CANARY,
        REPLY_CANARY,
        REPLY_CANARY.toUpperCase(),
        "arbiter.test",
      ]) {
        expect(result.reason).not.toContain(secret);
      }
      expect(validate(result), JSON.stringify(validate.errors)).toBe(true);
    },
  );
});
