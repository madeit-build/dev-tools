import { expect, test } from "vitest";
import { runDoctor } from "./doctor.js";

const good = {
  name: "first",
  tryNext: "do this",
  check: () => Promise.resolve("fine"),
};
const bad = {
  name: "second",
  tryNext: "do that",
  check: () => Promise.reject(new Error("no answer")),
};

test("every check is run and named, and a failed one says what to try", async () => {
  const said: string[] = [];
  expect(await runDoctor([bad, good], (line) => said.push(line))).toBe(false);
  expect(said).toEqual([
    "FAIL  second: no answer",
    "      try: do that",
    "ok    first: fine",
  ]);
});

test("all good is good, and no checks at all is not", async () => {
  expect(await runDoctor([good], () => undefined)).toBe(true);
  expect(await runDoctor([], () => undefined)).toBe(false);
});
