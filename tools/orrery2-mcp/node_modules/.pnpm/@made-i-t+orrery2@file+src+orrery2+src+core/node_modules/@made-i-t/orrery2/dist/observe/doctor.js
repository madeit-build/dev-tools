"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NO_CHECKS = void 0;
exports.readSink = readSink;
const facts_1 = require("../facts");
// The sink belongs to the doctor: three tab separated fields a row, and this
// line last when the run finished.
const COMPLETE = "__complete__\t__complete__\tok";
const STATUSES = new Set(["ok", "warn", "fail"]);
const clean = (text) => (0, facts_1.cleanText)(text).trim();
// A doctor run as facts. A health fact is about a check, because that is
// what the doctor knows; which unit the check is about is another rule's
// guess, kept apart so it can be drawn as one.
exports.NO_CHECKS = "the run holds no checks";
function readSink(text, host, at) {
    const source = { kind: "observed", by: "doctor", at: (0, facts_1.isoTime)(at) };
    const problems = [];
    const statusOf = new Map();
    let complete = false;
    let unread = 0;
    // A file that passed through Windows ends its lines with a carriage return.
    text.split(/\r?\n/).forEach((line, index) => {
        if (line === "")
            return;
        if (line === COMPLETE) {
            complete = true;
            return;
        }
        const fields = line.split("\t");
        const [section, label, status] = fields.map(clean);
        if (fields.length !== 3 || !section || !label) {
            problems.push(`line ${index + 1}: not three tab separated fields`);
            unread += 1;
            return;
        }
        if (!STATUSES.has(status)) {
            problems.push(`line ${index + 1}: status is not ok, warn or fail`);
            unread += 1;
            return;
        }
        const check = (0, facts_1.checkId)(host, section, label);
        if (statusOf.has(check))
            problems.push(`line ${index + 1}: ${section}/${label} is reported twice; the later row is kept`);
        statusOf.set(check, status);
    });
    const facts = [...statusOf].flatMap(([check, status]) => [
        { subject: check, predicate: "is", object: "check", source },
        { subject: check, predicate: "on", object: (0, facts_1.hostId)(host), source },
        { subject: check, predicate: "health", object: status, source },
    ]);
    // Partial results are still results, but a run cut short, or one with a
    // row we could not read, must never pass for a clean one. These travel as
    // facts so every answer that uses the run says so, not only stderr.
    const caveat = (what) => void facts.push({
        subject: (0, facts_1.hostId)(host),
        predicate: "skipped",
        object: `doctor: ${what}`,
        source,
    });
    if (!complete)
        caveat("the run did not finish");
    if (unread > 0)
        caveat(`${unread} ${unread === 1 ? "row" : "rows"} could not be read`);
    if (complete && unread === 0 && statusOf.size === 0)
        caveat(exports.NO_CHECKS);
    return { facts, problems, complete, unread };
}
//# sourceMappingURL=doctor.js.map