import type { Fact, Source } from "./fact";
import { isId, parseId } from "./ids";
import { PREDICATES } from "./predicates";

export const REDACTED = "<redacted>";

// Nix base32 excludes e, o, t, and u. Matching the real alphabet is what keeps
// a path that merely starts with /nix/store from being mangled.
const STORE_HASH = "[0-9a-df-np-sv-z]{32}";
const STORE_PATH_PREFIX = new RegExp(`^/nix/store/${STORE_HASH}-[^/]+/(.*)$`);
// The name is kept and the hash dropped: the name says what runs, the hash is
// machine-specific churn and a local filesystem detail.
const STORE_PATH_ANYWHERE = new RegExp(`/nix/store/${STORE_HASH}-([^/\\s]+)`, "g");
// Any absolute path under any user's home, on macOS or Linux.
const HOME_PATH_ANYWHERE = /\/(?:Users|home)\/[^/\s]+(?=\/)/g;
// A home path whose tail sits inside a repo, where a repo-relative path is
// both possible and more useful than a tilde.
const HOME_REPO_PATH = /^\/(?:Users|home)\/[^/]+\/(?:.*\/)?[^/]+\/((?:nix|src|docs)\/.*)$/;

// For any free-form string that may embed paths.
export function scrubText(text: string): string {
  return text.replace(STORE_PATH_ANYWHERE, "<store>/$1").replace(HOME_PATH_ANYWHERE, "~");
}

// For a source file: the path inside the flake or the repo.
export function toRepoPath(path: string): string {
  const store = STORE_PATH_PREFIX.exec(path);
  if (store) return store[1]!;
  const home = HOME_REPO_PATH.exec(path);
  if (home) return home[1]!;
  return scrubText(path);
}

// Matches on the NAME, never the value. That a service reads a secret called
// X is worth knowing; the value never is. url, dsn and connection are here
// because a connection string routinely carries a password in its userinfo.
const SECRET_NAME =
  /(secret|password|passwd|_pw\b|pw_|token|api[_-]?key|apikey|access[_-]?key|credential|private[_-]?key|ssh[_-]?key|signing|salt|cert|pem|auth|bearer|session|cookie|dsn|connection[_-]?string|database[_-]?url)/i;

export const isSecretName = (name: string): boolean => SECRET_NAME.test(name);

// sops-nix and systemd's LoadCredential. Neither holds a secret at evaluation
// time, but a path into either says a secret lands there, and the file name
// often names the credential.
const SECRET_VALUE_PATH = /\/run\/(?:secrets|credentials)\//;
const EVIDENCE_KEY = /^([A-Za-z0-9_.-]+)\s*=/;

function cleanText(text: string): string {
  return SECRET_VALUE_PATH.test(text) ? REDACTED : scrubText(text);
}

function cleanEvidence(evidence: string): string {
  const key = EVIDENCE_KEY.exec(evidence);
  if (key && isSecretName(key[1]!)) return REDACTED;
  return cleanText(evidence);
}

// A module's id is built from the file Nix named, which is a store path or a
// path into somebody's home until this runs.
function cleanId(id: string): string {
  const { kind, name } = parseId(id);
  return kind === "module" ? `module:${toRepoPath(name)}` : id;
}

function cleanSource(source: Source): Source {
  return source.kind === "inferred" ? { ...source, evidence: cleanEvidence(source.evidence) } : source;
}

// Everything that reaches a snapshot goes through here. Pure, so the same
// facts always sanitize to the same facts.
export function sanitizeFact(fact: Fact): Fact {
  // Decided by the predicate, never by what the text looks like: a
  // description that happens to read "host:x" is still a description.
  const object = PREDICATES[fact.predicate]?.object === "id" && isId(fact.object)
    ? cleanId(fact.object)
    : typeof fact.object === "string" ? cleanText(fact.object) : fact.object;
  return { ...fact, subject: cleanId(fact.subject), object, source: cleanSource(fact.source) };
}
