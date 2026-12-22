import { expect, test } from "vitest";
import { readCommand } from "./command.js";

test("the commands it knows", () => {
  expect(readCommand(["deploy", "vik"])).toEqual({ do: "open", target: "vik" });
  expect(readCommand(["watch", "deploy", "box"])).toEqual({
    do: "watch",
    target: "box",
    thenClose: false,
  });
  expect(readCommand(["watch", "deploy", "box", "--then-close"])).toEqual({
    do: "watch",
    target: "box",
    thenClose: true,
  });
  expect(readCommand(["doctor"])).toEqual({ do: "doctor" });
  for (const ask of ["--help", "-h", "help"])
    expect(readCommand([ask])).toEqual({ do: "help" });
});

test("a host name that could be read as anything else is refused before it reaches ssh or Rex", () => {
  for (const host of [
    "-oProxyCommand=x",
    "vik;id",
    "vik box",
    "$(id)",
    "../vik",
    "",
    "VIK",
    "vik\n",
  ]) {
    expect(readCommand(["deploy", host])).toEqual({
      do: "usage",
      why: expect.stringContaining("host") as string,
    });
  }
});

test("anything else is the usage, with why", () => {
  for (const args of [
    [],
    ["deploy"],
    ["deploy", "vik", "now"],
    ["watch", "vik"],
    ["bakeoff"],
  ])
    expect(readCommand(args).do).toBe("usage");
});

test("a host we do not deploy is refused with the ones we do, not waited for forever", () => {
  expect(readCommand(["deploy", "vikk"])).toEqual({
    do: "usage",
    why: "vikk is not a host we deploy. Those are: box, cerberus, vik",
  });
});
