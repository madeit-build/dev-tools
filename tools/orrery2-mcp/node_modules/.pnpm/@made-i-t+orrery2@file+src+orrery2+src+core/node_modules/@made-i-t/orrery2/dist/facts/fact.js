"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.factKey = factKey;
exports.compareFacts = compareFacts;
// What a fact states, apart from who said it and when. Two snapshots hold the
// same statement when their keys match, which is what a comparison subtracts.
function factKey(fact) {
    return JSON.stringify([fact.subject, fact.predicate, fact.object]);
}
function compareFacts(a, b) {
    const left = factKey(a), right = factKey(b);
    return left < right ? -1 : left > right ? 1 : 0;
}
//# sourceMappingURL=fact.js.map