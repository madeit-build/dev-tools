import { expect, test } from "vitest";
import { closeLaterArguments, paneState, watchArguments } from "./rex.js";

test("a wait that gave up is a running pane, one that answered is an ended pane", () => {
  expect(
    paneState({
      status: 1,
      stdout: "",
      stderr: "Error: wait timed out after 1s: context deadline exceeded",
    }),
  ).toBe("running");
  expect(
    paneState({ status: 0, stdout: '{"exit_code":0}\n', stderr: "" }),
  ).toBe("ended");
});

test("a command that ended with 3 is ended, though 3 is also Rex's word for no such pane", () => {
  expect(
    paneState({
      status: 3,
      stdout: '{"exit_code":3,"error":"exit status 3"}\n',
      stderr: "Error: exit status 3",
    }),
  ).toBe("ended");
  expect(
    paneState({
      status: 3,
      stdout: "",
      stderr: 'Error: block target "block:x" not found',
    }),
  ).toBe("gone");
});

test("any other answer is an error and not a guess", () => {
  expect(() =>
    paneState({ status: 1, stdout: "", stderr: "Error: connection refused" }),
  ).toThrow(/connection refused/);
});

test("the pane opens beside the caller's own, without the cursor, and stays when its command ends", () => {
  const args = watchArguments("above", "vik", "block:me", {
    node: "/n/node",
    script: "/s/main.js",
    path: "/bin",
  });
  expect(args.slice(0, args.indexOf("--"))).toEqual([
    "split",
    "--block",
    "block:me",
    "--split",
    "above",
    "--focus=false",
    "--keep-open",
    "--label",
    "deploy vik",
    "--shell",
    "none",
    "--env",
    "PATH=/bin",
    "--json",
  ]);
  expect(args.slice(args.indexOf("--") + 1)).toEqual([
    "/n/node",
    "/s/main.js",
    "watch",
    "deploy",
    "vik",
    "--then-close",
  ]);
});

test("closing later is a job of its own, and the pane's id is an argument and never shell text", () => {
  expect(closeLaterArguments("block:a", 10)).toEqual([
    "-c",
    'sleep "$1"; exec rex block close "$2"',
    "close-later",
    "10",
    "block:a",
  ]);
});
