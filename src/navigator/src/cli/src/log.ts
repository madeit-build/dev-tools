// Structured log lines on stderr, one JSON object per event, matching the
// convention orrery's extract package set for this repo. The report itself
// goes to stdout; logs never pollute it.
export function log(event: string, fields: Record<string, unknown> = {}): void {
  process.stderr.write(
    JSON.stringify({ ts: new Date().toISOString(), event, ...fields }) + "\n",
  );
}
