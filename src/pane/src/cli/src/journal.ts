import { stripVTControlCharacters } from "node:util";

export interface Entry {
  readonly text: string;
  readonly run: string;
  readonly cursor: string;
  readonly begins: boolean;
  readonly result: string | undefined;
}

// systemd's fixed id for "a unit is starting" (SD_MESSAGE_UNIT_STARTING).
const UNIT_STARTING = "7d4958e842da4a758f6c1cdc7b36dcc5";
const COLOR = /(\u001b\[[0-9;]*m)/;
const CONTROL_EXCEPT_TAB = /[^\P{Cc}\t]/gu;

/** journald sends a message holding control characters as an array of bytes, and one over its size limit as null. */
export function messageText(message: unknown): string {
  if (typeof message === "string") return message;
  if (Array.isArray(message))
    return Buffer.from(message as number[]).toString("utf8");
  return "(a line too long for the journal to send)";
}

/** Colors survive. Anything else that could move the cursor, set a title or reach the clipboard does not. */
export function printable(text: string): string {
  return text
    .split(COLOR)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : stripVTControlCharacters(part).replace(CONTROL_EXCEPT_TAB, ""),
    )
    .join("");
}

function parseObject(line: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export function parseEntry(line: string): Entry | undefined {
  const fields = parseObject(line);
  if (fields === undefined) return undefined;
  const run = fields._SYSTEMD_INVOCATION_ID ?? fields.INVOCATION_ID;
  const cursor = fields.__CURSOR;
  if (typeof run !== "string" || typeof cursor !== "string") return undefined;

  // journald sets _PID itself, so only systemd can claim to be process 1.
  const fromSystemd = fields._PID === "1";
  const endsStart = fromSystemd
                    && fields.JOB_TYPE === "start"
                    && typeof fields.JOB_RESULT === "string";
  return {
    text: messageText(fields.MESSAGE),
    run,
    cursor,
    begins: fromSystemd && fields.MESSAGE_ID === UNIT_STARTING,
    result: endsStart ? (fields.JOB_RESULT as string) : undefined,
  };
}
