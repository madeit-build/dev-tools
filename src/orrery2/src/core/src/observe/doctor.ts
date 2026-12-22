import {
  checkId,
  cleanText,
  hostId,
  isoTime,
  type Fact,
  type Source,
} from "../facts";

// What an outside source gave us, and what in it could not be read.
export interface Observed {
  facts: Fact[];
  problems: string[];
}

// The sink belongs to the doctor: three tab separated fields a row, and this
// line last when the run finished.
const COMPLETE = "__complete__\t__complete__\tok";
const STATUSES = new Set(["ok", "warn", "fail"]);
export const clean = (text: string): string => cleanText(text).trim();

// A doctor run as facts. A health fact is about a check, because that is
// what the doctor knows; which unit the check is about is another rule's
// guess, kept apart so it can be drawn as one.
export const NO_CHECKS = "the run holds no checks";

export interface Sink extends Observed {
  complete: boolean;
  // Rows refused because they were not a check and a status.
  unread: number;
}

// One row of a run as its reader found it: a check and its status, or why it
// is neither. `where` is how that reader's owner would find it again.
export type Row = { where: string } & (
  { section: string; label: string; status: string } | { refused: string }
);

// A run's rows as facts, whatever carried them here.
export function runFacts(
  rows: Row[],
  complete: boolean,
  host: string,
  at: string,
): Sink {
  const source: Source = { kind: "observed", by: "doctor", at: isoTime(at) };
  const problems: string[] = [];
  const statusOf = new Map<string, string>();
  let unread = 0;

  for (const row of rows) {
    const refused =
      "refused" in row
        ? row.refused
        : STATUSES.has(row.status)
          ? null
          : "status is not ok, warn or fail";
    if (refused !== null || "refused" in row) {
      problems.push(`${row.where}: ${refused}`);
      unread += 1;
      continue;
    }
    const check = checkId(host, row.section, row.label);
    if (statusOf.has(check))
      problems.push(
        `${row.where}: ${row.section}/${row.label} is reported twice; the later row is kept`,
      );
    statusOf.set(check, row.status);
  }

  const facts: Fact[] = [...statusOf].flatMap(([check, status]) => [
    { subject: check, predicate: "is", object: "check", source },
    { subject: check, predicate: "on", object: hostId(host), source },
    { subject: check, predicate: "health", object: status, source },
  ]);
  // Partial results are still results, but a run cut short, or one with a
  // row we could not read, must never pass for a clean one. These travel as
  // facts so every answer that uses the run says so, not only stderr.
  const caveat = (what: string): void =>
    void facts.push({
      subject: hostId(host),
      predicate: "skipped",
      object: `doctor: ${what}`,
      source,
    });
  if (!complete) caveat("the run did not finish");
  if (unread > 0)
    caveat(`${unread} ${unread === 1 ? "row" : "rows"} could not be read`);
  if (complete && unread === 0 && statusOf.size === 0) caveat(NO_CHECKS);
  return { facts, problems, complete, unread };
}

export function readSink(text: string, host: string, at: string): Sink {
  // A file that passed through Windows ends its lines with a carriage return.
  const lines = text.split(/\r?\n/);
  const rows = lines.flatMap((line, index): Row[] => {
    if (line === "" || line === COMPLETE) return [];
    const where = `line ${index + 1}`;
    const fields = line.split("\t");
    const [section, label, status = ""] = fields.map(clean);
    return fields.length !== 3 || !section || !label
      ? [{ where, refused: "not three tab separated fields" }]
      : [{ where, section, label, status }];
  });
  return runFacts(rows, lines.includes(COMPLETE), host, at);
}
