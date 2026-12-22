import { expect, test } from "vitest";
import { run } from "./processes.js";

test("a command's status and words come back, good or bad", async () => {
  expect(await run("sh", ["-c", "echo out; echo err >&2; exit 4"])).toEqual({
    status: 4,
    stdout: "out\n",
    stderr: "err\n",
  });
});

test("a command that hangs, is killed or is not there is an answer to retry on, not a crash", async () => {
  const hung = await run("sleep", ["30"], 50);
  expect(hung.status).toBe(-1);
  expect(hung.stderr).toContain("sleep did not finish");
  const killed = await run("sh", ["-c", "kill -9 $$"]);
  expect(killed.status).toBe(-1);
  expect(killed.stderr).toContain("sh did not finish");
  const missing = await run("no-such-command-here", []);
  expect(missing.status).toBe(-1);
  expect(missing.stderr).toContain("no-such-command-here could not be run");
});
