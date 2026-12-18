// One chat request to a model behind the fleet's GPU arbiter, and what came
// back: the model's answer, or the arbiter's own word for why there is none.
// The arbiter's refusal is the part that is ours; a chat SDK drops it (see
// the ADR).

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

// Both are claims the arbiter reads from headers. The class picks the
// admission lane; the consumer is the name on the arbiter's records.
export type Caller = {
  consumer: string;
  class: "background" | "interactive";
};

export type ChatRequest = {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  // The server constrains decoding to one JSON object.
  json?: boolean;
  thinking?: boolean;
};

export type Send = (
  url: string,
  body: Uint8Array,
  headers: Record<string, string>,
  signal: AbortSignal,
) => Promise<{ status: number; body: Uint8Array }>;

export type ChatOptions = {
  timeoutMs: number;
  signal?: AbortSignal;
  send?: Send;
};

// Why the GPU is lawfully elsewhere: Gufo lent out, on its way out, or the
// lane held past the arbiter's wait. A scheduled absence, not a fault.
export const HANDED_OFF_DECISIONS = [
  "refuse-handed-off",
  "refuse-handing-off",
  "refuse-busy",
] as const;
export type HandedOffDecision = (typeof HANDED_OFF_DECISIONS)[number];

type Told = { reason: string; ms: number };

// answered: the model replied. Whether a blank reply counts is the caller's rule,
//   and finishReason is how the caller tells a reply cut off at its token cap
//   ("length") from one that ran to its end ("stop").
// handed-off: the arbiter said the GPU is lawfully elsewhere.
// refused: any other answer that is not a 2xx.
// unreadable: a 2xx whose body is not a chat reply, so something else answered.
// unreachable: no connection, or it dropped.
// timed-out: no whole answer inside timeoutMs.
// stopped: the caller's signal aborted first.
export type ChatResult =
  | (Told & {
      outcome: "answered";
      status: number;
      content: string;
      tokens: number;
      finishReason?: string;
      completionTokens?: number;
    })
  | (Told & { outcome: "handed-off"; status: 503; decision: HandedOffDecision })
  | (Told & { outcome: "refused"; status: number; decision?: string })
  | (Told & { outcome: "unreadable"; status: number })
  | (Told & { outcome: "unreachable" | "timed-out" | "stopped" });

export type Outcome = ChatResult["outcome"];

// The arbiter's own pattern for a consumer it will record.
const CONSUMER = /^[a-z0-9-]{1,32}$/;
// A decision is copied into the reason, which callers log.
const DECISION = /^[a-z][a-z0-9-]{0,63}$/;
const ERROR_CODE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
// A finish reason goes back to a caller who logs it.
const FINISH_REASON = /^[a-z][a-z_]{0,31}$/;

// Gufo rejects chunked bodies. A body that is whole when fetch gets it goes
// out with a Content-Length, and the headers name the same length.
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

// The reason goes back to a caller who logs it, so an endpoint that could
// hold a secret is refused and never quoted. The URL parser's own error is
// not passed on: some runtimes put the input in it.
function target(endpoint: string): string {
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
      "the endpoint carries credentials; the arbiter takes none in a URL",
    );
  }
  if (url.search !== "" || url.hash !== "") {
    throw new Error(
      "the endpoint carries a query or fragment; pass the arbiter's base URL",
    );
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}/v1/chat/completions`;
}

function encoded(request: ChatRequest): Uint8Array {
  if (request.model === "") throw new Error("the request names no model");
  if (request.messages.length === 0)
    throw new Error("the request has no message to send");
  return new TextEncoder().encode(
    JSON.stringify({
      model: request.model,
      messages: request.messages,
      ...(request.temperature === undefined
        ? {}
        : { temperature: request.temperature }),
      stream: false,
      chat_template_kwargs: { enable_thinking: request.thinking === true },
      ...(request.maxTokens === undefined
        ? {}
        : { max_tokens: request.maxTokens }),
      ...(request.json === true
        ? { response_format: { type: "json_object" } }
        : {}),
    }),
  );
}

function parsed(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    return undefined;
  }
}

function decisionOf(body: Uint8Array): string | undefined {
  const decision = (parsed(body) as { decision?: unknown } | null | undefined)
    ?.decision;
  return typeof decision === "string" && DECISION.test(decision)
    ? decision
    : undefined;
}

type Reply = {
  content: string;
  tokens: number;
  finishReason?: string;
  completionTokens?: number;
};

const wholeCount = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : undefined;

function replyOf(body: Uint8Array): Reply | undefined {
  const payload = parsed(body) as
    | {
        choices?: {
          message?: { content?: unknown };
          finish_reason?: unknown;
        }[];
        usage?: { total_tokens?: unknown; completion_tokens?: unknown };
      }
    | null
    | undefined;
  const choice = Array.isArray(payload?.choices)
    ? payload.choices[0]
    : undefined;
  const content = choice?.message?.content;
  if (typeof content !== "string") return undefined;
  const finish = choice?.finish_reason;
  const completionTokens = wholeCount(payload?.usage?.completion_tokens);
  return {
    content,
    tokens: wholeCount(payload?.usage?.total_tokens) ?? 0,
    ...(typeof finish === "string" && FINISH_REASON.test(finish)
      ? { finishReason: finish }
      : {}),
    ...(completionTokens === undefined ? {} : { completionTokens }),
  };
}

// Only the error's code. Its message can quote the URL it was fetching.
function transportCode(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const code = (error.cause as { code?: unknown } | undefined)?.code
               ?? (error as { code?: unknown }).code;
  return typeof code === "string" && ERROR_CODE.test(code) ? code : undefined;
}

const isHandedOff = (
  decision: string | undefined,
): decision is HandedOffDecision =>
  (HANDED_OFF_DECISIONS as readonly string[]).includes(decision ?? "");

export async function chat(
  endpoint: string,
  caller: Caller,
  request: ChatRequest,
  options: ChatOptions,
): Promise<ChatResult> {
  const url = target(endpoint);
  if (!CONSUMER.test(caller.consumer)) {
    throw new Error(
      "the consumer must be 1 to 32 of a-z, 0-9 and hyphen, or the arbiter records it as none",
    );
  }
  const body = encoded(request);
  const { timeoutMs, send = overHttp } = options;

  const started = performance.now();
  const told = (reason: string): Told => ({
    reason,
    ms: Math.round(performance.now() - started),
  });

  // A function, so the check after the request is not narrowed away by this one.
  const stoppedByCaller = (): boolean => options.signal?.aborted === true;

  if (stoppedByCaller())
    return { outcome: "stopped", ...told("stopped before anything was sent") };
  if (!(timeoutMs > 0))
    return {
      outcome: "timed-out",
      ...told("no time was left for the request, so nothing was sent"),
    };

  const deadline = AbortSignal.timeout(timeoutMs);
  const signal =
    options.signal === undefined
      ? deadline
      : AbortSignal.any([options.signal, deadline]);

  let answer: { status: number; body: Uint8Array };
  try {
    answer = await send(
      url,
      body,
      {
        "Content-Type": "application/json",
        "Content-Length": String(body.byteLength),
        "X-Arbiter-Class": caller.class,
        "X-Arbiter-Consumer": caller.consumer,
      },
      signal,
    );
  } catch (error) {
    if (stoppedByCaller())
      return {
        outcome: "stopped",
        ...told("stopped before the arbiter answered"),
      };
    if (
      deadline.aborted
      || (error instanceof Error && error.name === "TimeoutError")
    )
      return {
        outcome: "timed-out",
        ...told(`no whole answer within ${timeoutMs} ms`),
      };
    const code = transportCode(error);
    return {
      outcome: "unreachable",
      ...told(
        code === undefined
          ? "the request failed before any answer"
          : `the request failed before any answer: ${code}`,
      ),
    };
  }

  const { status } = answer;
  if (status >= 200 && status < 300) {
    const reply = replyOf(answer.body);
    if (reply === undefined)
      return {
        outcome: "unreadable",
        status,
        ...told(
          `HTTP ${status} with a body that is not a chat reply: choices[0].message.content is not a string`,
        ),
      };
    return {
      outcome: "answered",
      status,
      ...reply,
      ...told(
        reply.finishReason === "length"
          ? `the model was cut off at its token cap, ${reply.tokens} tokens`
          : `the model answered, ${reply.tokens} tokens`,
      ),
    };
  }

  const decision = decisionOf(answer.body);
  if (status === 503 && isHandedOff(decision))
    return {
      outcome: "handed-off",
      status,
      decision,
      ...told(`the arbiter has the GPU elsewhere: ${decision}`),
    };
  return {
    outcome: "refused",
    status,
    ...(decision === undefined ? {} : { decision }),
    ...told(
      decision === undefined
        ? `HTTP ${status} with no decision in the body`
        : `HTTP ${status}, decision ${decision}`,
    ),
  };
}
