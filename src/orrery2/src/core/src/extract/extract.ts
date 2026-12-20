import { createHash } from "node:crypto";
import {
  cleanFlakeRef,
  compareFacts,
  factKey,
  fleetId,
  hostId,
  sanitizeFact,
  type Fact,
} from "../facts";
import { RULES } from "../rules/registry";
import { discoverHosts, type HostRef } from "./discover";
import { flakeMetadata, nixEval, NixError, type FlakeMetadata } from "./nix";

// Everything orrery knows about one revision of one flake: declared and
// inferred facts, sanitized, in a stable order.
export interface Snapshot {
  rev: string;
  // No commit names this tree. The revision is then the hash of its contents.
  dirty: boolean;
  flake: string;
  at: string;
  facts: Fact[];
}

// What extraction reaches outside itself for. Injected, so its tests need no
// working nix and no clock.
export interface Deps {
  hosts(flakeRef: string): Promise<HostRef[]>;
  metadata(flakeRef: string): Promise<FlakeMetadata>;
  evaluate(flakeRef: string, attrPath: string, apply: string): Promise<unknown>;
  now(): Date;
  log(event: string, fields: Record<string, unknown>): void;
}

export const SYSTEM: Deps = {
  hosts: (flakeRef) => discoverHosts(flakeRef),
  metadata: (flakeRef) => flakeMetadata(flakeRef),
  evaluate: (flakeRef, attrPath, apply) => nixEval(flakeRef, attrPath, apply),
  now: () => new Date(),
  log: (event, fields) => {
    process.stderr.write(`${JSON.stringify({ event, ...fields })}\n`);
  },
};

const ROOTS = {
  nixos: "nixosConfigurations",
  darwin: "darwinConfigurations",
} as const;

function revisionOf(metadata: FlakeMetadata): { rev: string; dirty: boolean } {
  if (metadata.revision) return { rev: metadata.revision, dirty: false };
  // The tree's own hash, shortened and made filename-safe. Two different
  // uncommitted states get two snapshots; the same state gets the same one.
  const contents =
    metadata.locked?.narHash ?? metadata.dirtyRevision ?? "unknown";
  return {
    rev: `dirty-${createHash("sha256").update(contents).digest("hex").slice(0, 16)}`,
    dirty: true,
  };
}

export async function extract(
  flakeRef: string,
  deps: Deps = SYSTEM,
): Promise<Snapshot> {
  const metadata = await deps.metadata(flakeRef);
  const { rev, dirty } = revisionOf(metadata);
  const source = { kind: "declared", rev } as const;
  const facts: Fact[] = [];
  const found = await deps.hosts(flakeRef);

  // An id is "<kind>:<host>/<name>", so a host with no name, or with a slash
  // in it, cannot be told apart from another. It is left out and counted.
  const hosts = found.filter(
    (host) => host.name !== "" && !host.name.includes("/"),
  );
  if (hosts.length < found.length) {
    facts.push({
      subject: fleetId(),
      predicate: "skipped",
      object: `${found.length - hosts.length} hosts have a name that cannot be part of an id (empty, or holding a slash)`,
      source,
    });
  }

  await Promise.all(
    hosts.map(async (host) => {
      const id = hostId(host.name);
      facts.push({ subject: id, predicate: "is", object: "host", source });
      facts.push({
        subject: id,
        predicate: "platform",
        object: host.kind,
        source,
      });
      const rules = RULES.filter((rule) => rule.platform === host.kind);
      if (rules.length === 0) {
        facts.push({
          subject: id,
          predicate: "skipped",
          object: `no rules for ${host.kind} yet`,
          source,
        });
        return;
      }
      await Promise.all(
        rules.map(async (rule) => {
          const attrPath = [
            `${ROOTS[host.kind]}."${host.name}"`,
            rule.reads.root,
            ...(rule.reads.attr ? [rule.reads.attr] : []),
          ].join(".");
          try {
            const derived = rule.derive(
              host.name,
              (await deps.evaluate(
                flakeRef,
                attrPath,
                rule.reads.apply,
              )) as never,
              rev,
              metadata.path ?? null,
            );
            facts.push(...derived);
            deps.log("rule.done", {
              rule: rule.name,
              host: host.name,
              facts: derived.length,
            });
          } catch (error) {
            // Only the kind: an evaluation error's text can quote any part of the
            // config. The run goes on, and the gap is a fact a query can show.
            const kind = error instanceof NixError ? error.kind : "rule-error";
            facts.push({
              subject: id,
              predicate: "skipped",
              object: `${rule.name}: ${kind}`,
              source,
            });
            deps.log("rule.failed", {
              rule: rule.name,
              host: host.name,
              kind,
              hint: `run: nix eval --json '<flake>#${attrPath}' --apply '<the ${rule.name} rule's projection>' to see the error`,
            });
          }
        }),
      );
    }),
  );

  const once = new Map(
    facts.map(sanitizeFact).map((fact) => [factKey(fact), fact]),
  );
  return {
    rev,
    dirty,
    flake: cleanFlakeRef(flakeRef),
    at: deps.now().toISOString(),
    facts: [...once.values()].sort(compareFacts),
  };
}
