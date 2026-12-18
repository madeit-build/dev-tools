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
const OTHER_CREDENTIAL_LABEL = /password|passwd|secret|authorization|api[_-]?key/i;
const COUNT_VALUE = /^["']?\d{1,10}["']?[,;.)\]}]*$/;

function labelledValue(
  match: string,
  label: string | undefined,
  scheme: string | undefined,
  value: string | undefined,
): string {
  if (label === undefined || value === undefined) return REDACTED;
  // Already scrubbed: replacing it again would eat the punctuation after it.
  if (value.startsWith(REDACTED)) return match;
  const counted = scheme === undefined
    && TOKEN_LABEL.test(label)
    && !OTHER_CREDENTIAL_LABEL.test(label)
    && COUNT_VALUE.test(value);
  return counted ? match : `${label}${scheme ?? ""}${REDACTED}`;
}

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
    // The user and host stay: they say which account, and only the password opens it.
    pattern: /\b([a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@]{1,256}:)[^\s/@]{1,256}@/gi,
    replace: (_match, upToPassword) => `${upToPassword ?? ""}${REDACTED}@`,
  },
  {
    name: "labelled-value",
    // The [:=] separator is required so prose like "the secret sauce" survives.
    // The bounded identifier around the keyword catches DB_PASSWORD and
    // secret_key. The optional quote before the separator is JSON's closing
    // quote on the key. A quoted value goes whole, spaces included.
    pattern: /\b([A-Za-z0-9_-]{0,40}(?:token|password|passwd|secret|authorization|api[_-]?key)[A-Za-z0-9_-]{0,40}["']?\s*[:=]\s*)((?:bearer|basic|digest|token)\s+)?("[^"\n]{0,1024}"|'[^'\n]{0,1024}'|\S+)/gi,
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
  { name: "jwt", pattern: /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g },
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
