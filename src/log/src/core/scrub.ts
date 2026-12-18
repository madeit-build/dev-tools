// Credential scrubbing of free text: the half of redaction that reads values.
// `redact` drops attributes by key and never looks at a value, so a credential
// inside a message, an error or a line of someone else's output gets past it.
// What counts as secret-shaped in our text is our policy, so the rules are ours
// (see the ADR). This module imports nothing.

export const REDACTED = "[redacted]";

export interface ScrubRule {
  /** What `scrubbed` counts under. Safe to log. */
  readonly name: string;
  /** Needs the g flag. */
  readonly pattern: RegExp;
  /**
   * What stands in for a match, given the match and its groups. Returning the
   * match unchanged keeps it. Without this the whole match becomes REDACTED.
   */
  readonly replace?: (match: string, ...groups: (string | undefined)[]) => string;
}

export interface Scrubbed {
  readonly text: string;
  /** Rule name to how many matches that rule changed. Names and counts only. */
  readonly hits: Readonly<Record<string, number>>;
}

// Encoded bytes mix upper, lower and digits. A long path or a kebab-case name
// fits the same alphabet and almost never does, so length cannot tell them
// apart and this can. The cost: an unlabelled all-lowercase secret passes.
function looksEncoded(run: string): boolean {
  return /[A-Z]/.test(run) && /[a-z]/.test(run) && /[0-9]/.test(run);
}

const onlyIfEncoded = (match: string): string => (looksEncoded(match) ? REDACTED : match);

// A count is a number, not a credential, and this library serves LLM tooling
// where `max_tokens: 8192` is the most common line of all. Only a token label
// earns it: nobody counts passwords.
const TOKEN_LABEL = /tokens?/i;
const OTHER_CREDENTIAL_LABEL = /password|passwd|passphrase|secret|credential|api[_-]?key|private[_-]?key|access[_-]?key/i;
const COUNT_VALUE = /^["']?\d{1,10}(?:\.\d{1,6})?["']?[,;.)\]}]*$/;

// The words that make a label a credential's. `authorization` and `cookie`
// have rules of their own, because their values run to the end of the line.
const CREDENTIAL_WORDS =
  "token|password|passwd|passphrase|secret|credentials?|api[_-]?key|private[_-]?key|access[_-]?key";

// The shapes a value takes after a label, tried in this order.
// A marker already in place, so a second pass changes nothing. Text glued to a
// marker is not one: the marker must not shelter what follows it.
const MARKER = String.raw`\[redacted\](?![A-Za-z0-9])`;
// JSON inside a JSON string: the quotes arrive escaped. The value closes on a
// quote escaped to the same depth as the one that opened it, so a more deeply
// escaped quote inside the value is content and not the end.
const ESCAPED_QUOTED = String.raw`(?<dq>\\{1,4})"[^\n]{0,1024}?(?<!\\)\k<dq>"|(?<sq>\\{1,4})'[^\n]{0,1024}?(?<!\\)\k<sq>'`;
// A quoted value goes whole, spaces and escaped quotes included.
const QUOTED = String.raw`"(?:[^"\\\n]|\\.){0,1024}"|'(?:[^'\\\n]|\\.){0,1024}'`;
// A quote that never closes, as in a truncated log: the rest of the line goes.
const UNCLOSED = String.raw`\\{0,4}["'][^\n]*`;
const QUOTED_FORMS = `${MARKER}|${ESCAPED_QUOTED}|${QUOTED}|${UNCLOSED}`;
// A bare number ends where it ends. Without this, a count that is kept would
// take the rest of a compact JSON line with it, and the next key's value too.
// It counts as bare only before a space, the end, a closing bracket, or a
// comma that starts something new: `123,abc` is one value, not a number.
const NUMBER = String.raw`\d{1,10}(?:\.\d{1,6})?(?=\s|$|[)\]}](?![A-Za-z0-9])|,(?:\s|["']|$))`;
// An object or array under a credential label: the rest of the line goes. Its
// first word alone would leave every value inside it standing.
const BRACKETED = String.raw`[{\[][^\n]*`;
const VALUE = `${QUOTED_FORMS}|${NUMBER}|${BRACKETED}|\\S+`;

// A credential that is one word: it ends at a space or the end, or at the quote
// that closes the argument it sits in. Anything else after it (a comma, a
// name="value" parameter) means the credential goes on, and one word is not it.
const ONE_WORD = String.raw`[^\s"',]+(?=\s|$|["'](?:\s|$|[,}\]]))`;

// A label, then JSON's closing quote on the key (escaped or not), then the separator.
// The [:=] is required so prose like "the secret sauce" survives. The bounded
// identifier around the keyword catches DB_PASSWORD and secret_key.
const labelOf = (keyword: string): string =>
  String.raw`\b([A-Za-z0-9_-]{0,40}(?:${keyword})[A-Za-z0-9_-]{0,40}\\{0,4}["']?\s*[:=]\s*)`;

function labelledValue(
  match: string,
  label: string | undefined,
  scheme: string | undefined,
  value: string | undefined,
): string {
  // A value that is already the marker comes back as the same text.
  if (label === undefined || value === undefined) return REDACTED;
  const counted = scheme === undefined
    && TOKEN_LABEL.test(label)
    && !OTHER_CREDENTIAL_LABEL.test(label)
    && COUNT_VALUE.test(value);
  return counted ? match : `${label}${scheme ?? ""}${REDACTED}`;
}

function authorizationValue(
  _match: string,
  label: string | undefined,
  scheme: string | undefined,
): string {
  // A value that is already the marker comes back as the same text, so no check for it.
  return label === undefined ? REDACTED : `${label}${scheme ?? ""}${REDACTED}`;
}

// A cookie label followed by one plain word is a setting. A number is one only
// under a label that says so (cookie_max_age): a session id can be all digits.
const SETTING_WORD = /^(?:true|false|yes|no|on|off|enabled|disabled|null|none)[,;]?\s*$/i;
const SETTING_NUMBER = /^\d{1,10}[,;]?\s*$/;
// The setting's own word, right after the cookie word. Anywhere else it is a
// coincidence: ACCOUNT_COOKIE holds "count" and manager_cookie holds "age".
const NUMBER_LABEL = /cookies?[_-]?(?:max[_-]?age|age|ttl|count|size|expir[a-z]*|lifetime|limit|max)(?![a-z])/i;

function cookieValue(match: string, label: string | undefined, value: string | undefined): string {
  if (label === undefined || value === undefined) return REDACTED;
  const setting = SETTING_WORD.test(value) || (SETTING_NUMBER.test(value) && NUMBER_LABEL.test(label));
  return setting ? match : `${label}${REDACTED}`;
}

// The part of curl's user:password word before the colon, when the colon sits
// outside any quote: whole quoted runs, plain characters, and a backslash
// with what it escapes (DOMAIN\user). A backslash before a quote is left for
// the escaped-quote form that follows.
const USER_RUNS = String.raw`(?:"[^"\n:]{0,256}"|'[^'\n:]{0,256}'|\\[^\s"':]|[^\s:"'\\]){0,256}`;

// What is left of a shell word: quoted runs, escapes and plain characters, up
// to a space that no quote holds.
const SHELL_WORD_TAIL = String.raw`(?:"(?:[^"\\\n]|\\.)*"?|'[^'\n]*'?|\\.|[^\s"'\\])`;

/**
 * Applied in this order. The PEM block is first: its body is base64 that the
 * blob rule would otherwise eat piecemeal, leaving the BEGIN and END lines.
 * Every quantifier that could run long is bounded or anchored, because callers
 * feed this text they do not control.
 */
export const DEFAULT_RULES: readonly ScrubRule[] = [
  {
    name: "pem-private-key",
    // Ends at the END line or at the end of the text: a key cut off by a
    // truncated log is still a key.
    pattern: /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g,
  },
  {
    name: "url-password",
    // The user (which may be empty) and the host stay: they say which account,
    // and only the password opens it. The password runs to the last @ before
    // the path, so one that holds an @ goes whole. Failing that it may hold a
    // slash, and runs to the last @ before a space or another URL.
    // The lookaheads are a port: a dev server's /@vite/client, or an email in
    // a query (?to=a@b), has the same shape as a password. They sit in the
    // pattern so a URL with a port never matches, and the scan goes on to the
    // URL after it. Digits before anything else (#, or a ? with no name=) are
    // a password.
    pattern: /\b([a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@]{0,256}:)(?!\d{1,5}\?[\w.-]{1,64}=)(?:[^\s/]{1,256}|(?!\d{1,5}\/)(?:(?!:\/\/)\S){1,256})@/gi,
    replace: (_match, upToPassword) => `${upToPassword ?? ""}${REDACTED}@`,
  },
  {
    name: "authorization-header",
    // Bearer, Basic and token carry one word. Any other scheme (Digest, a
    // signature, Negotiate, or none) can spread its credential over several
    // parts, so the rest of the line goes.
    pattern: new RegExp(
      `${labelOf("authorization")}(?:((?:bearer|basic|token)\\s+)(${MARKER}|${ONE_WORD})|(${QUOTED_FORMS}|[^\\n]+))`,
      "gi",
    ),
    replace: authorizationValue,
  },
  {
    name: "cookie-header",
    // Several name=value pairs, any of which can be the session, so the rest
    // of the line goes. A setting stays (`UseCookies = false`): that is the
    // whole rest of the line being one plain word or number.
    pattern: new RegExp(`${labelOf("cookie")}(${QUOTED_FORMS}|[^\\n]+)`, "gi"),
    replace: cookieValue,
  },
  {
    name: "curl-user",
    // curl's -u takes user:password as one shell word: quoted or not, the user
    // possibly empty, the value possibly attached (-uuser:pw), the flag
    // possibly the last of a combined run (-sSu). Tied to curl, because -u
    // means something else to most other commands. The password is the rest
    // of that word as the shell reads it: to the closing quote (escapes
    // included), plus anything glued on after it. The colon may sit inside a
    // quote ("user:pw") or outside one ("user":pw).
    pattern: new RegExp(
      String.raw`\b(curl\b[^\n]{0,512}?\s(?:-[A-Za-z]{0,8}u|--user(?![A-Za-z-]))(?:[ \t]+|=)?)`
        + String.raw`(?:(${USER_RUNS}\\{0,4}"[^"\n:]{0,256}:)(?:[^"\\\n]|\\.)*("?)${SHELL_WORD_TAIL}*`
        + String.raw`|(${USER_RUNS}\\{0,4}'[^'\n:]{0,256}:)[^'\n]*('?)${SHELL_WORD_TAIL}*`
        + String.raw`|(${USER_RUNS}:)${SHELL_WORD_TAIL}+)`,
      "gi",
    ),
    replace: (_match, flag, doubleUser, doubleClose, singleUser, singleClose, bareUser) =>
      `${flag ?? ""}${doubleUser ?? singleUser ?? bareUser ?? ""}${REDACTED}${doubleClose ?? singleClose ?? ""}`,
  },
  {
    name: "flag-value",
    // --password hunter2: a space where a label has its separator. The value
    // is not another flag.
    pattern: new RegExp(
      `(?<![A-Za-z0-9_-])(--?[A-Za-z0-9_-]{0,40}(?:${CREDENTIAL_WORDS})[A-Za-z0-9_-]{0,40}[ \\t]+)(?!-)(${VALUE})`,
      "gi",
    ),
    replace: (match, label, value) => labelledValue(match, label, undefined, value),
  },
  {
    name: "labelled-value",
    pattern: new RegExp(
      `${labelOf(CREDENTIAL_WORDS)}((?:bearer|basic|digest|token)\\s+)?(${VALUE})`,
      "gi",
    ),
    replace: labelledValue,
  },
  { name: "github-token", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}/g },
  { name: "github-fine-grained-token", pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}/g },
  { name: "aws-access-key-id", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { name: "slack-token", pattern: /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g },
  // Anthropic and OpenAI keys. A kebab-case name can start with sk- too.
  { name: "sk-key", pattern: /\bsk-[A-Za-z0-9_-]{20,}/g, replace: onlyIfEncoded },
  { name: "npm-token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: "tailscale-key", pattern: /\btskey-[a-z]{1,16}-[A-Za-z0-9-]{10,}/g },
  // Upper case and digits only, so the blob rule's mixed-case test would keep it.
  { name: "age-secret-key", pattern: /\bAGE-SECRET-KEY-1[A-Z0-9]{50,}/g },
  {
    name: "jwt",
    // A match starts only at the head of a run, and every part is bounded, so a
    // run with no dots is not scanned whole from every eyJ in it. A token can
    // follow a hyphen or underscore inside the run (session-eyJ...): that
    // prefix is matched and put back.
    pattern: /(?<![A-Za-z0-9_-])((?:[A-Za-z0-9_-]{0,128}[-_])?)eyJ[A-Za-z0-9_-]{1,4096}\.[A-Za-z0-9_-]{1,8192}\.[A-Za-z0-9_-]{1,4096}/g,
    replace: (_match, prefix) => `${prefix ?? ""}${REDACTED}`,
  },
  // This takes a full commit hash too. A caller that prints commits drops the rule.
  { name: "long-hex", pattern: /\b[0-9a-fA-F]{32,}\b/g },
  {
    name: "encoded-blob",
    // No trailing \b: it would leave the '=' padding behind.
    pattern: /\b[A-Za-z0-9+/_-]{40,}={0,2}/g,
    replace: onlyIfEncoded,
  },
];

export function scrubbed(text: string, rules: readonly ScrubRule[] = DEFAULT_RULES): Scrubbed {
  const hits: Record<string, number> = {};
  let current = text;
  for (const rule of rules) {
    if (!rule.pattern.global) {
      throw new Error(
        `scrub rule "${rule.name}" needs a global pattern (the g flag), or it would redact only the first match`,
      );
    }
    const replace = rule.replace;
    current = current.replace(rule.pattern, (match: string, ...rest: unknown[]) => {
      // After the groups come the offset and the whole string; only strings before a number are groups.
      const offsetAt = rest.findIndex((value) => typeof value === "number");
      const groups = rest.slice(0, offsetAt) as (string | undefined)[];
      const replacement = replace === undefined ? REDACTED : replace(match, ...groups);
      if (replacement !== match) hits[rule.name] = (hits[rule.name] ?? 0) + 1;
      return replacement;
    });
  }
  return { text: current, hits };
}

export function scrub(text: string, rules: readonly ScrubRule[] = DEFAULT_RULES): string {
  return scrubbed(text, rules).text;
}
