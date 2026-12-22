import { expect, test } from "vitest";
import { HELLO, journalCommand, lookCommand, parseLook } from "./remote.js";

const UNIT = "fleet-deploy@vik.service";

test("a unit that is running gives its run and when it began", () => {
  expect(
    parseLook(
      "1797957154\nActiveState=activating\nInactiveExitTimestamp=@1797957100\nInvocationID=3153a06b\n",
    ),
  ).toEqual({ run: "3153a06b", since: 1797957100, now: 1797957154 });
});

test("a finished unit is not running, whatever its result field says", () => {
  expect(
    parseLook(
      "1797957154\nActiveState=inactive\nInactiveExitTimestamp=\nInvocationID=\n",
    ),
  ).toEqual({ run: undefined, since: undefined, now: 1797957154 });
  expect(
    parseLook(
      "1797957154\nActiveState=failed\nInactiveExitTimestamp=@1797957100\nInvocationID=3153a06b\n",
    )?.run,
  ).toBe(undefined);
});

test("an answer without the host's clock is no answer", () => {
  expect(parseLook("")).toBe(undefined);
  expect(parseLook("Unit not found")).toBe(undefined);
});

test("the remote commands name one unit and where to start", () => {
  expect(lookCommand(UNIT)).toContain(`systemctl show --timestamp=unix`);
  expect(journalCommand(UNIT, { since: 100 })).toContain(
    "--lines=all --since=@100",
  );
  expect(journalCommand(UNIT, { after: "s=ab;i=1;t=2" })).toContain(
    "--after-cursor='s=ab;i=1;t=2'",
  );
});

test("the host says hello before the journal, so a quiet journal is not mistaken for no connection", () => {
  expect(
    journalCommand(UNIT, { since: 100 }).startsWith(
      `echo ${HELLO}; exec journalctl `,
    ),
  ).toBe(true);
});

test("a cursor that could close its quotes is refused", () => {
  expect(() => journalCommand(UNIT, { after: "x'; id; '" })).toThrow(/cursor/);
});
