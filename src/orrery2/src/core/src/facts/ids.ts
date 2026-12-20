import type { Id } from "./fact";

// Kinds a host owns lead with the host, which is what keeps one host's caddy
// distinct from another's.
const HOSTED = ["unit", "check", "vhost", "port", "datastore"] as const;
const HOSTLESS = ["fleet", "host", "module", "identity"] as const;
export const KINDS = [...HOSTED, ...HOSTLESS] as const;
export type Kind = (typeof KINDS)[number];

const hosted = (kind: Kind): boolean =>
  (HOSTED as readonly string[]).includes(kind);

export const fleetId = (): Id => "fleet:fleet";
export const hostId = (name: string): Id => `host:${name}`;
export const moduleId = (repoPath: string): Id => `module:${repoPath}`;
// The unit keeps its suffix: caddy.service and caddy.socket are two things,
// and a dependency names its target with the suffix on.
export const unitId = (host: string, unit: string): Id =>
  `unit:${host}/${unit}`;
export const checkId = (host: string, section: string, label: string): Id =>
  `check:${host}/${section}/${label}`;

export interface ParsedId {
  kind: Kind;
  host: string | null;
  name: string;
}

export function parseId(id: Id): ParsedId {
  const at = id.indexOf(":");
  if (at <= 0) throw new Error(`malformed id, no kind before a colon: ${id}`);
  const kind = id.slice(0, at) as Kind;
  if (!(KINDS as readonly string[]).includes(kind))
    throw new Error(`unknown kind in id: ${id}`);

  const rest = id.slice(at + 1);
  if (!hosted(kind)) return { kind, host: null, name: rest };
  const slash = rest.indexOf("/");
  if (slash <= 0)
    throw new Error(`malformed id, a ${kind} needs a host and a name: ${id}`);
  return { kind, host: rest.slice(0, slash), name: rest.slice(slash + 1) };
}

export function isId(value: unknown): value is Id {
  if (typeof value !== "string") return false;
  try {
    parseId(value);
    return true;
  } catch {
    return false;
  }
}
