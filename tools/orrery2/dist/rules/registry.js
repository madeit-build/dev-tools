"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RULES = void 0;
const launchd_1 = require("./launchd");
const provenance_1 = require("./provenance");
const units_1 = require("./units");
// Every rule the extractor runs. Adding a kind of fact is adding a rule here;
// nothing calls a rule by name.
exports.RULES = [
    units_1.unitsRule,
    provenance_1.provenanceRule,
    launchd_1.launchdRule,
];
//# sourceMappingURL=registry.js.map