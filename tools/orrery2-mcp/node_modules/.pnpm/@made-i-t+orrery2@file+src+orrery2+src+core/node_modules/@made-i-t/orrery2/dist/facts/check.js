"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkFact = checkFact;
const ids_1 = require("./ids");
const predicates_1 = require("./predicates");
// What is wrong with a fact, or null. Every rule's output is held to this.
function checkFact(fact) {
    if (!(0, ids_1.isId)(fact.subject))
        return `subject is not an id: ${String(fact.subject)}`;
    const known = predicates_1.PREDICATES[fact.predicate];
    if (!known)
        return `unregistered predicate ${fact.predicate}; add it to predicates.ts with its reason`;
    if (known.object === "id" && !(0, ids_1.isId)(fact.object)) {
        return `${fact.predicate} on ${fact.subject} owes an id and got ${JSON.stringify(fact.object)}`;
    }
    if (known.object === "value"
        && typeof fact.object === "object"
        && fact.object !== null) {
        return `${fact.predicate} on ${fact.subject} owes a plain value`;
    }
    return null;
}
//# sourceMappingURL=check.js.map