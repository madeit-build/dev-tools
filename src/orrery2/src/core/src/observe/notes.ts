import { isId, printable, scrubText, type Fact, type Id } from "../facts";
import type { Observed } from "./doctor";

const clean = (text: string): string => scrubText(printable(text)).trim();

// One note as one line of the notes file. The file is the only thing here a
// person is meant to commit, so a line is plain JSON and nothing else.
export function noteLine(about: Id, text: string, by: string, at: string): string {
  if (!isId(about)) throw new Error(`a note is about something, and this is not an id: ${about}`);
  if (clean(text) === "") throw new Error("a note with no text says nothing");
  return JSON.stringify({ about, text: clean(text), by: clean(by), at }) + "\n";
}

// The notes file as facts a person wrote. A line that is not a note is
// reported and passed over; one bad line does not lose the rest.
export function readNotes(text: string): Observed {
  const facts: Fact[] = [];
  const problems: string[] = [];
  text.split("\n").forEach((line, index) => {
    if (line.trim() === "") return;
    const refuse = (why: string): void => void problems.push(`line ${index + 1}: ${why}`);
    let note: { about?: unknown; text?: unknown; by?: unknown; at?: unknown };
    try {
      note = JSON.parse(line) as typeof note;
    } catch {
      return refuse("not JSON");
    }
    if (note === null || typeof note !== "object") return refuse("not JSON");
    if (!isId(note.about)) return refuse("about is not an id");
    if (typeof note.text !== "string" || clean(note.text) === "") return refuse("no text");
    if (typeof note.at !== "string" || Number.isNaN(Date.parse(note.at))) return refuse("at is not a time");
    facts.push({
      subject: note.about, predicate: "note", object: clean(note.text),
      source: { kind: "noted", by: typeof note.by === "string" && clean(note.by) !== "" ? clean(note.by) : "someone", at: note.at },
    });
  });
  return { facts, problems };
}
