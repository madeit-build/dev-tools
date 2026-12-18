# `@madeit-build/arbiter`

Arbiter answers "did the model answer, and if not, who has the GPU": it sends
one request to a model behind the fleet's GPU arbiter and returns the model's
answer or the arbiter's reason for refusing.

The request goes out with the platform's `fetch`. What this package owns is the
arbiter's contract: the two headers it reads, the single attempt, and which
refusals mean the GPU is lawfully elsewhere. The reasons are in
[`docs/adrs/2026-12-17-arbiter-the-refusal-is-ours-and-fetch-carries-it.md`](../../docs/adrs/2026-12-17-arbiter-the-refusal-is-ours-and-fetch-carries-it.md).

## Usage

```ts
import { chat } from "@madeit-build/arbiter/chat";

const result = await chat(
  "http://127.0.0.1:11435",
  { consumer: "docsis-triage", class: "background" },
  {
    model: "qwen3.8-flash-next:IQ4_XS",
    messages: [{ role: "user", content: "Say it in two sentences." }],
    temperature: 0.2,
  },
  { timeoutMs: 300_000 },
);

if (result.outcome === "answered") use(result.content);
else if (result.outcome === "handed-off")
  carryOnWithoutTheModel(result.decision);
else console.error(result.reason);
```

### The request

| Field         | Sent as                                 | Default           |
| ------------- | --------------------------------------- | ----------------- |
| `model`       | `model`                                 | required          |
| `messages`    | `messages`                              | required          |
| `temperature` | `temperature`                           | left to the model |
| `maxTokens`   | `max_tokens`                            | no cap            |
| `json`        | `response_format: {type:"json_object"}` | free text         |
| `thinking`    | `chat_template_kwargs.enable_thinking`  | `false`           |

`stream` is always `false`. The body goes out whole with a `Content-Length`,
because Gufo rejects chunked bodies.

### The caller

`consumer` is the name the arbiter writes on its records and metrics. It must
be 1 to 32 of `a-z`, `0-9` and hyphen, which is the arbiter's own rule; any
other name is recorded there as `none`, so `chat` refuses it up front.

`class` picks the admission lane. The arbiter maps `background` to its `bulk`
class and `interactive` to its `programmatic` class; what each lane may do is
the arbiter's declared policy, not this package's.

### What `chat` returns

`chat` makes one attempt and does not throw for anything the network or the
arbiter does. It returns the outcome, one line saying why, and how long it
took. The shape is `schema/madeit-arbiter-chat-v1.json`.

| Outcome       | Meaning                                                       | Also carries                                                               |
| ------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `answered`    | a 2xx with a chat reply                                       | `content`, `tokens`, `status`, maybe `finishReason` and `completionTokens` |
| `handed-off`  | a 503 whose decision says the GPU is lawfully elsewhere       | `decision`, `status`                                                       |
| `refused`     | any other status that is not a 2xx                            | `status`, maybe `decision`                                                 |
| `unreadable`  | a 2xx whose body is not a chat reply: something else answered | `status`                                                                   |
| `unreachable` | no connection, or it dropped                                  |                                                                            |
| `timed-out`   | no whole answer inside `timeoutMs`                            |                                                                            |
| `stopped`     | the caller's `signal` aborted first                           |                                                                            |

An `answered` reply carries `finishReason` when the engine gave one. `length`
means the model hit `maxTokens` and the reply is cut off; a model that thinks
can spend the whole cap on reasoning and leave `content` empty, and this is
the only way to tell that from a blank reply. `completionTokens` is how many
tokens the model wrote, reasoning included.

The hand-off decisions are `refuse-handed-off` (Gufo is lent out),
`refuse-handing-off` (it is on its way out) and `refuse-busy` (the lane stayed
held past the arbiter's wait). They are exported as `HANDED_OFF_DECISIONS`. A
hand-off can last hours: a caller that must say something says it without the
model, and a caller that can wait tries again on its next run.

Whether a blank `content` counts as an answer is the caller's rule. A page that
must not go out empty checks it; `chat` returns what the model sent, whitespace
included.

A refusal is not retried. The arbiter waits before it refuses, so asking again
at once asks a busy arbiter the same question.

`timeoutMs` covers the whole exchange, body included. Zero or less means no
time is left: nothing is sent and the outcome is `timed-out`.

`schema/chat-cases.json` is the table of answers and outcomes. The tests run
it, and a port to another language is not done until it passes the same table.

`chat` throws for one thing, a mistake in the call: an endpoint that is not an
`http` or `https` URL or that carries a user, a password, a query or a
fragment; a consumer name the arbiter would not record; an empty model; or no
messages. The error never repeats the endpoint.

## Dependencies

**Shallow**, in the terms of the shared-package ADR: there are none. It uses
`fetch`, `AbortSignal` and `TextEncoder`, which Node 22 and Bun both have.

## Security

**Reads:** the request it is handed and the arbiter's response. No files, no
environment variables.

**Executes:** nothing. It makes one HTTP request to the one endpoint it is
given.

**Never emits:** the prompt, the model's reply, or the endpoint in `reason`.
The reply is returned in `content` and nowhere else. A decision is copied into
the reason only when it is a plain lowercase name, and a transport failure is
named by its error code, never by the error's message, which can quote the URL.
The result is meant to be logged as it is. What a caller does with `content` is
the caller's to scrub.

**Who the caller is, what proves it, what they may do:** the caller is whoever
can reach the arbiter's port. Nothing proves it: the arbiter asks for no
credential, and its host's firewall opens the port to the tailnet only, so the
network path is the only check. `consumer` and `class` are claims the arbiter uses for its records
and for picking a lane, not for trust. What a caller may do is decided by the
arbiter: it admits, waits or refuses by class and by what holds the GPU.

## Consumers

box.provisioning builds this package from this repo's source at the commit its
flake pins, and runs these tests in that build. It runs under Bun there, so the
package uses nothing that only Node has.
