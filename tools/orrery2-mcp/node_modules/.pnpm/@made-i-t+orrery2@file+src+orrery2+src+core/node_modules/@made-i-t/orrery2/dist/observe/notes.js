"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.noteLine = noteLine;
exports.readNotes = readNotes;
const facts_1 = require("../facts");
const clean = (text) => (0, facts_1.cleanText)(text).trim();
// An id that would print differently than it reads is not one we will hold:
// it carries an escape, a store path or somebody's home.
const holdable = (about) => (0, facts_1.isId)(about) && (0, facts_1.cleanId)(about) === about;
const timeOrNull = (at) => {
    try {
        return typeof at === "string" ? (0, facts_1.isoTime)(at) : null;
    }
    catch {
        return null;
    }
};
// One note as one line of the notes file. The file is the only thing here a
// person is meant to commit, so it is cleaned on the way in as well as out.
function noteLine(about, text, by, at) {
    if (!holdable(about))
        throw new Error("a note is about something, and that is not an id we can hold");
    if (clean(text) === "")
        throw new Error("a note with no text says nothing");
    return (JSON.stringify({ about, text: clean(text), by: clean(by), at: (0, facts_1.isoTime)(at) })
        + "\n");
}
// The notes file as facts a person wrote. A line that is not a note is
// reported and passed over; one bad line does not lose the rest.
function readNotes(text) {
    const facts = [];
    const problems = [];
    text.split("\n").forEach((line, index) => {
        if (line.trim() === "")
            return;
        const refuse = (why) => void problems.push(`line ${index + 1}: ${why}`);
        let note;
        try {
            note = JSON.parse(line);
        }
        catch {
            return refuse("not JSON");
        }
        if (note === null || typeof note !== "object")
            return refuse("not JSON");
        if (!holdable(note.about))
            return refuse("about is not an id");
        if (typeof note.text !== "string" || clean(note.text) === "")
            return refuse("no text");
        const at = timeOrNull(note.at);
        if (at === null)
            return refuse("at is not a time");
        const by = typeof note.by === "string" && clean(note.by) !== ""
            ? clean(note.by)
            : "someone";
        facts.push({
            subject: note.about,
            predicate: "note",
            object: clean(note.text),
            source: { kind: "noted", by, at },
        });
    });
    return { facts, problems };
}
//# sourceMappingURL=notes.js.map