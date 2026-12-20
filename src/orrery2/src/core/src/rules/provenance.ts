import { compareFacts, factKey, moduleId, unitId, type Fact } from "../facts";
import type { Rule } from "./rule";

interface Definition {
  file: string;
  names: string[];
}

export interface RawProvenance {
  services: Definition[];
  timers: Definition[];
}

// definitionsWithLocations, not options.<path>.files. The former says which
// file contributed which keys; the latter says only that several files
// touched the option, which would tie every module to every unit.
const DEFINITIONS =
  "builtins.map (d: { file = d.file; names = if builtins.isAttrs d.value then builtins.attrNames d.value else []; })";
const APPLY = `o: {
  services = ${DEFINITIONS} o.services.definitionsWithLocations;
  timers = ${DEFINITIONS} o.timers.definitionsWithLocations;
}`;

function derive(host: string, raw: RawProvenance, rev: string): Fact[] {
  const facts: Fact[] = [];
  const source = { kind: "declared", rev } as const;
  for (const [suffix, definitions] of [
    ["service", raw.services],
    ["timer", raw.timers],
  ] as const) {
    for (const definition of definitions) {
      // The file as Nix named it. The sanitizer turns it into a path inside
      // the repository before anything is written.
      const module = moduleId(definition.file);
      facts.push({
        subject: module,
        predicate: "is",
        object: "module",
        source,
      });
      for (const name of definition.names) {
        facts.push({
          subject: unitId(host, `${name}.${suffix}`),
          predicate: "declared-in",
          object: module,
          source,
        });
      }
    }
  }
  const once = new Map(facts.map((fact) => [factKey(fact), fact]));
  return [...once.values()].sort(compareFacts);
}

export const provenanceRule: Rule<RawProvenance> = {
  name: "provenance",
  platform: "nixos",
  reads: { root: "options", attr: "systemd", apply: APPLY },
  derive,
};
