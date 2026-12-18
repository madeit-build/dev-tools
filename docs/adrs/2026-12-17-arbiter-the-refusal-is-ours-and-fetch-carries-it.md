# Arbiter: the refusal is ours, and fetch carries the request

**Status:** accepted
**Date:** 2026-12-17

## Context

Every model the fleet serves sits behind box's GPU arbiter. A caller posts an
OpenAI-style chat request to it with two extra headers, `X-Arbiter-Class` and
`X-Arbiter-Consumer`. The arbiter either forwards the request to the engine or
answers `503` with a JSON record whose `decision` field says why, for example
`{"decision": "refuse-handed-off", "tenant": "gufo", ...}`.

About ten programs in box.provisioning make that call, each with its own copy
of the code. The side-quest caretaker's copy says in a comment that it was
written to match hippocampus's. The copies agree on the one rule that matters:
three decisions (`refuse-handed-off`, `refuse-handing-off`, `refuse-busy`) mean
the GPU is lawfully elsewhere, which is a scheduled absence and not a fault.
A caretaker stops its night on those. The DOCSIS triage sends its page as plain
text instead of waiting for the model.

Those programs are moving to TypeScript one at a time, and each port would
write the call again. A shared package needs a decision first, because two
standing rules pull against each other here:

- We do not own implementations of general-purpose specs, and the OpenAI chat
  API is close to one.
- We own the logic that makes the infrastructure ours, and reading the
  arbiter's refusal is that logic.

What a caller needs from whatever sends the request:

1. **The arbiter's decision.** Without it a hand-off looks like an outage.
2. **One attempt.** A refusal is an answer. Retrying a `503` asks a busy
   arbiter the same question again, and the arbiter already waits before it
   refuses.
3. **A body sent whole, with a `Content-Length`.** Gufo rejects chunked
   request bodies.
4. **A deadline and a stop signal**, because the caretaker's night has one
   budget and each call gets what is left of it.
5. **A request field outside the OpenAI API:** `chat_template_kwargs`, which
   turns the model's thinking off.

## What was measured

On 2026-12-17, from the published tarballs.

**`openai` 7.77.0** (the official SDK):

- 25,031,537 bytes unpacked, no runtime dependencies, optional peers only.
- It builds its error from the response body's `error` key and nothing else:
  `core/error.js` reads `const error = errorResponse?.['error']` and passes
  that to the error's constructor. The arbiter's record has no `error` key, so
  `decision` does not reach the thrown error.
- `maxRetries` defaults to 2 (`client.js`: `@param {number}
[opts.maxRetries=2]`). It can be set to 0.

**`ai` 7.1.14 with `@ai-sdk/openai-compatible` 3.0.109** (the Vercel AI SDK):

- Installed with scripts disabled: 32 packages, 27 MB.
- How it reports a body like the arbiter's was not measured. The size already
  decided it.

**What the request and the reply actually use:** one `POST`, seven JSON
fields out, and two fields back (`choices[0].message.content` and
`usage.total_tokens`). No streaming, no tools, no images, no token counting.

## Decision

`@madeit-build/arbiter` sends the request with the platform's `fetch` and
reads the answer itself. It takes no chat SDK.

- The package is named for the arbiter, not for chat. Its scope is one request
  to a model behind the arbiter, returning the model's answer or the arbiter's
  reason for refusing. `chat` is its first subpath export; embeddings and
  rerank join as their callers port.
- `fetch` and `JSON` are the general-purpose implementations in use. What the
  package owns is the arbiter's contract: the two headers, the single attempt,
  the reading of `decision`, and which decisions mean handed off.
- The reply is read as two fields. A `2xx` body without them is `unreadable`,
  not an empty answer.
- It returns an outcome and does not throw for anything the network or the
  arbiter does, the same shape as `@madeit-build/telemetry`'s `post`.

## Consequences

### Gained

- One place holds the list of hand-off decisions. A new one in the arbiter is
  one change here, with a cases file that every port has to pass.
- No dependency at all, so the package is shallow in the shared-package ADR's
  terms and any consumer may take it.
- A caller can log the result as it is: the reason never carries the prompt,
  the reply, or the endpoint.

### Paid

- We read the OpenAI reply shape ourselves. If a caller needs streaming or
  tool calls, that is a real protocol and this decision is reopened then, not
  stretched.
- The hand-off list is a copy of what the arbiter's C# decides. Nothing fails
  in this repo when the arbiter adds a decision; the arbiter's change has to
  come with one here.
- Request fields the engine adds later reach callers only when this package
  adds them.

## Alternatives considered

**The `openai` SDK.** The mature implementation of the API. Rejected on the
measurement above: it drops the one field the callers exist to read, so every
caller would catch its error and re-read the raw response, which is the code
this package replaces. Its default of two retries is also wrong for a refusal,
though that is one option to set.

**The Vercel AI SDK.** Rejected on size: 32 packages to post one JSON body.

**Keep one copy per program.** Rejected: the copies already cite each other in
comments, and the hippocampus port alone would add five more.

**Put it in box.provisioning.** The callers all live there today. Rejected:
the Mac-side tools reach the same arbiter, and box.provisioning already takes
its shared TypeScript from this repo's packages.
