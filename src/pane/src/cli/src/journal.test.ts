import { expect, test } from "vitest";
import { messageText, parseEntry, printable } from "./journal.js";

const bytes = (text: string): number[] => [...Buffer.from(text)];

test("journald sends a line with colors in it as bytes, and it reads the same as text", () => {
  expect(messageText(bytes("\u001b[32mok\u001b[0m  café"))).toBe(
    "\u001b[32mok\u001b[0m  café",
  );
  expect(messageText("plain")).toBe("plain");
  expect(messageText(null)).toBe("(a line too long for the journal to send)");
});

test("colors reach the terminal and nothing else that steers it does", () => {
  expect(printable("\u001b[1;31mred\u001b[0m\tx")).toBe(
    "\u001b[1;31mred\u001b[0m\tx",
  );
  expect(printable("a\u001b[2Jb\u001b]0;title\u0007c\rd\u0007e\u009b2Jf")).toBe(
    "abcdef",
  );
  expect(printable("\u001b]52;c;aGk=\u001b\\copied")).toBe("copied");
});

test("an entry says which run it belongs to, whether the line is the run's or systemd's about it", () => {
  const own = parseEntry(
    JSON.stringify({
      MESSAGE: "building",
      _PID: "77",
      _SYSTEMD_INVOCATION_ID: "aaa",
      __CURSOR: "c1",
    }),
  );
  expect(own).toEqual({
    text: "building",
    run: "aaa",
    cursor: "c1",
    begins: false,
    result: undefined,
  });
  const starting = {
    MESSAGE: "Starting deploy",
    MESSAGE_ID: "7d4958e842da4a758f6c1cdc7b36dcc5",
    INVOCATION_ID: "aaa",
    __CURSOR: "c0",
  };
  expect(parseEntry(JSON.stringify({ ...starting, _PID: "1" }))).toEqual({
    text: "Starting deploy",
    run: "aaa",
    cursor: "c0",
    begins: true,
    result: undefined,
  });
  expect(parseEntry(JSON.stringify({ ...starting, _PID: "77" }))?.begins).toBe(
    false,
  );
});

test("only systemd's own word on the start job is a result", () => {
  const ended = (fields: object) =>
    parseEntry(
      JSON.stringify({
        MESSAGE: "x",
        INVOCATION_ID: "aaa",
        __CURSOR: "c",
        JOB_TYPE: "start",
        JOB_RESULT: "done",
        ...fields,
      }),
    )?.result;
  expect(ended({ _PID: "1" })).toBe("done");
  expect(ended({ _PID: "1", JOB_RESULT: "failed" })).toBe("failed");
  expect(ended({ _PID: "77" })).toBe(undefined);
  expect(ended({ _PID: "1", JOB_TYPE: "stop" })).toBe(undefined);
});

test("a line that is not an entry is nothing, not a crash", () => {
  for (const line of [
    "",
    "-- No entries --",
    "{",
    "[]",
    "null",
    '{"MESSAGE":"x"}',
  ])
    expect(parseEntry(line)).toBe(undefined);
});
