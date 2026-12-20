"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.provenanceRule = void 0;
const facts_1 = require("../facts");
// definitionsWithLocations, not options.<path>.files. The former says which
// file contributed which keys; the latter says only that several files
// touched the option, which would tie every module to every unit.
const DEFINITIONS = "builtins.map (d: { file = d.file; names = if builtins.isAttrs d.value then builtins.attrNames d.value else []; })";
const APPLY = `o: {
  services = ${DEFINITIONS} o.services.definitionsWithLocations;
  timers = ${DEFINITIONS} o.timers.definitionsWithLocations;
}`;
// A file of this flake is named by its path in the repository. Any other
// file came in through an input, and says so: every input's source is called
// "source" in the store, so with the store prefix simply stripped, nixpkgs'
// own caddy module would read as a file of ours.
const STORE_ROOT = /^\/nix\/store\/[^/]+\//;
function moduleOf(file, flakePath) {
    if (flakePath && file.startsWith(`${flakePath}/`))
        return { id: (0, facts_1.moduleId)(file.slice(flakePath.length + 1)), kind: "module" };
    if (flakePath && STORE_ROOT.test(file))
        return {
            id: (0, facts_1.moduleId)(`input/${file.replace(STORE_ROOT, "")}`),
            kind: "input module",
        };
    // Where the flake sits is not known, so neither is whose file this is. The
    // sanitizer turns it into a path inside the repository before it is kept.
    return { id: (0, facts_1.moduleId)(file), kind: "module" };
}
function derive(host, raw, rev, flakePath) {
    const facts = [];
    const source = { kind: "declared", rev };
    for (const [suffix, definitions] of [
        ["service", raw.services],
        ["timer", raw.timers],
    ]) {
        for (const definition of definitions) {
            const module = moduleOf(definition.file, flakePath);
            facts.push({
                subject: module.id,
                predicate: "is",
                object: module.kind,
                source,
            });
            for (const name of definition.names) {
                facts.push({
                    subject: (0, facts_1.unitId)(host, `${name}.${suffix}`),
                    predicate: "declared-in",
                    object: module.id,
                    source,
                });
            }
        }
    }
    const once = new Map(facts.map((fact) => [(0, facts_1.factKey)(fact), fact]));
    return [...once.values()].sort(facts_1.compareFacts);
}
exports.provenanceRule = {
    name: "provenance",
    platform: "nixos",
    reads: { root: "options", attr: "systemd", apply: APPLY },
    derive,
};
//# sourceMappingURL=provenance.js.map