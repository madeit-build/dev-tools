# Log: the text scrub's rules are ours

**Status:** accepted
**Date:** 2026-12-18

## Context

`@madeit-build/log` redacts by key. `redact` drops an attribute whose name is
credential-shaped and never reads a value, and the README says so: a
credential inside a message gets past it.

Several programs read text they do not control and then log it, post it or
hand it to a model, so each wrote its own value scrubber:

- The side-quest caretaker (box.provisioning, `scrub.ts`): six patterns and a
  mixed-case test for encoded blobs. Its comment says it started from
  reverie's copy and widened it.
- Reverie (box.provisioning, Python): three patterns. It has no rule for a
  GitHub token, a JWT or a PEM key.
- The hippocampus cue hook (agent-utilities, bash): its own copy.

The copies have drifted, and each port to TypeScript would write another.
Side quest 306 asks for one shared scrubber with pluggable stages and tested
defaults, "OSS or hand-rolled".

Two standing rules pull against each other:

- Reach for a well-supported open-source package before building it.
- Own the logic that makes the infrastructure ours. What counts as
  secret-shaped in our text, and what must survive (a repo path, a token
  count), is policy.

So the candidates were measured before anything was written.

## The measurement

One corpus, run on 2026-12-18 through the caretaker's scrub and three
packages:

- 25 texts holding a secret that must not survive: labelled values, bearer
  and basic headers, hex and base64 runs, a JWT, a PEM key, URL passwords,
  and vendor-shaped tokens (GitHub, AWS, Slack, Anthropic, OpenAI, npm,
  Tailscale, age).
- 13 lines that must come back unchanged: prose that uses the words secret
  and bearer, long repo paths, dates, a short commit hash, an email address,
  and `max_tokens: 8192, total_tokens: 61`.
- 4 hostile inputs of 80,000 to 100,000 characters, with a 200 ms limit each.

| Candidate                                           | Secrets caught | Lines kept | Hostile inputs over 200 ms |
| --------------------------------------------------- | -------------- | ---------- | -------------------------- |
| The caretaker's `scrub`                             | 19 of 25       | 12 of 13   | 0                          |
| `@secretlint/core` 14.1.0 with the recommend preset | 8 of 25        | 13 of 13   | 0                          |
| `@logtape/redaction` 2.4.3, its five patterns       | 3 of 25        | 9 of 13    | 3 (about 5 s each)         |
| `@zapier/secret-scrubber` 1.4.0                     | 0 of 25        | 0 of 13    | 0                          |

What disqualified each:

- **secretlint** knows vendor formats and nothing else. It has no rule for
  `PASSWORD=...`, an `Authorization` header, or an unlabelled hex or base64
  run, which is most of what our text carries. Its entry point,
  `lintSource`, is async, so every caller's scrub would become an `await`.
  The vendor-shaped tokens in the corpus are fakes, and some may not match a
  vendor's exact format, so its 8 is a floor, not a ceiling. The gap that
  disqualifies it is in the shapes it has no rule for at all.
- **`@logtape/redaction`** is for personal data: email addresses, card
  numbers, US and Korean identity numbers, and a JWT. Its card-number pattern
  redacted the dates in `2026-12-18` and `2026-11-18`. Three of the four
  hostile inputs took about 5 s each.
- **`@zapier/secret-scrubber`** removes values it is handed, or values found
  under credential-named keys of an object. It does not detect a secret in
  free text. Given plain text and no known values, it threw on every line.

The measurement also found three defects in the caretaker's scrub:

- `{"password": "hunter2hunter2"}` passed untouched. JSON's closing quote
  sits between the key and the colon.
- `https://deploy:pw@host` and `postgres://app:pw@db` passed untouched.
- `max_tokens: 8192, total_tokens: 61` was redacted. `redact` already exempts
  token counts by key; the text scrub did not.

## Decision

### 1. The rules are ours, in `@madeit-build/log/scrub`

A subpath export of the log package, under the anatomy ADR's first decision:
it fits the package's scope (redaction is one of the three things the README
says it enforces) and needs no new runtime dependency. The module imports
nothing, so a caller that only scrubs does not load logtape.

It starts from the caretaker's patterns, fixes the three defects, and adds
rules for a PEM key cut off before its END line, for `Authorization` and
`Cookie` headers, for command-line flags and `curl -u`, and for six vendor
prefixes.

### 2. A rule is data, and the defaults are a list

A rule is a name, a global pattern and an optional `replace`. `scrub(text,
rules)` applies a list in order, and `DEFAULT_RULES` is the default. A caller
drops a rule by name or adds its own. That is the pluggable stage side quest
306 asks for, with no plugin framework.

### 3. It returns its evidence and does not log

`scrubbed` returns the text and a count per rule name, under the anatomy
ADR's fourth decision. The counts never hold what was removed.

### 4. A label survives its value

`DB_PASSWORD=hunter2` becomes `DB_PASSWORD=[redacted]`, and a URL keeps its
user and host. The caretaker replaced the label too. A reader who cannot tell
what was redacted cannot tell whether it mattered.

### 5. The contract is the cases file

`src/log/schema/scrub-cases.json` holds every case: the text, whether it must
be redacted or kept, the rule that must fire, the value that must be gone, and
for some the exact output. Vendor-shaped fakes are stored in parts and joined
by the test, so a secret scanner reading this repo does not take a fixture for
a live token. There is no JSON Schema: the function returns a string and a
count map, and the cases say everything a schema would.

No Python or bash port is written now. The anatomy ADR's third decision says a
port waits for a consumer, and reverie and the cue hook are both due to move
to TypeScript.

### 6. The logger does not scrub

`getLogger` keeps redacting by key only. Scrubbing every body would change
records for every existing caller and cost a regex pass per log line on
hookd's hot path. A caller that logs text it does not control scrubs it first.

## What the new export measures

Against the same corpus: 24 of 25 caught, 13 of 13 kept, no hostile input
over 200 ms.

Six security reviews, one pass of our own, and a run over 81,042 lines of
box.provisioning's docs then found defects the corpus could not. Each was
reproduced before it was fixed:

- **Shapes the rules read wrongly.** A URL password with an empty user, or
  holding an `@` or a `/`. JSON inside a JSON string, where the quotes arrive
  escaped, at any depth. A quoted value cut off before its close. An
  `Authorization` header with a scheme other than Bearer or Basic. A
  `curl -u` value that is quoted, attached to its flag, or has no user. A
  `Token` scheme whose credential is a quoted parameter.
- **A match that swallowed a secret.** A rule consumes what it matches,
  whether it keeps it or redacts it. A marker already in the text sheltered
  what was glued to it. A port URL kept whole took a credentialed URL after it
  along. A token count kept whole took the rest of a compact JSON line. An
  outer label took `{"db":` as its value and left the value inside standing.
  The fix in each case is the same: the match ends where its own value ends,
  in the pattern, so the scan goes on.
- **Shapes with no rule.** A `Cookie` header, `--password hunter2`,
  `curl -u user:pw`, and the labels `passphrase`, `private_key`, `credentials`
  and `access_key`.
- **A slow pattern.** `"eyJ-".repeat(25000)` took 2.7 s in the JWT rule.
- **Text taken that should not be.** `UseCookies = false`, and the closing
  quote of a quoted curl header.

The corpus caught none of these, which is the limit of a corpus written by the
author of the rules. The suite now runs 148 cases and 43 hostile inputs.
Sixty-eight deliberate breaks of `scrub.ts` each fail at least one test. Seven more
survived along the way: three lines were dead code and are gone, and four
behaviors had no case and now do.

Six of the fixes were themselves wrong and a later review caught them: a
cookie rule narrowed until it missed `SESSION_COOKIE=`, a Bearer value that
stopped at any quote, a cookie exemption that kept an all-digit session id as
if it were a setting, a label check that found "count" inside
`ACCOUNT_COOKIE`, and a curl user that lost its backslash and its length. A rule here is easy to make worse while making it
tidier, which is the argument for the cases file.

The run over the docs changed 285 of 81,042 lines. The docs hold no secrets,
so each is a false positive or a deliberate example. The largest groups: the
first word after a label used in prose or code (161), commit hashes and image
digests (57), and URL paths that mix case and digits (40).

## Consequences

### Gained

- One scrubber with one set of cases. A fix lands once.
- The three defects are fixed for every caller that moves onto it.
- "Why was this redacted" has an answer: the rule's name.

### Paid

- We own vendor prefixes. When a vendor changes a token format, nobody tells
  us. Six one-line rules, each with a case, is the whole exposure, and the
  generic rules (a label, a long encoded run) catch most tokens regardless.
- A secret named in prose ("the password is hunter2") passes: nothing marks
  where the value starts.
- The one corpus miss stays a miss: an unlabelled secret with no mix of upper
  case, lower case and digits passes. Catching it means redacting long repo
  paths, which made a caretaker report unreadable.
- `long-hex` takes a full commit hash. A caller that prints commits has to
  drop the rule.
- `encoded-blob` takes a URL path that mixes upper case, lower case and
  digits over 40 characters. Not fixed here: a signed URL carries its secret
  in exactly that position.
- A caller must remember to scrub. Nothing in the logger enforces it.

## Alternatives considered

**secretlint as the scrubber.** Rejected on the measurement: 17 of 25 missed,
by design.

**Our rules plus secretlint as a stage.** Better coverage of vendor formats as
they change. Rejected for now: it makes `scrub` async for every caller and
puts secretlint's rule packages into the caretaker's pinned `node_modules`.
The rule list leaves the door open: a consumer that wants it can run
secretlint itself and scrub the result.

**`@logtape/redaction`.** Same vendor as the library this package wraps, and
no dependencies. Rejected on the measurement: wrong target, redacts dates, and
slow on hostile input.

**Keep one copy per program.** Rejected: the copies have already drifted, and
the weakest one has no rule for a GitHub token.

**Scrub inside the logger.** Rejected under decision 6.

## Follow-up work

- Move the caretaker onto the export (box.provisioning), keeping its
  `truncate`, which is not scrubbing.
- Reverie and the cue hook take the export when they port.
- Home-path redaction has two copies that disagree on purpose (`<path>` in
  hang, the file's basename in seaboard). Whether it belongs beside `scrub` is
  not decided here.
