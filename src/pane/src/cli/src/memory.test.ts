import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { fileMemory } from "./memory.js";

const fresh = (): string =>
  join(mkdtempSync(join(tmpdir(), "pane-")), "state", "panes.json");

test("what is written is read back, and nothing written is nothing", () => {
  const memory = fileMemory(fresh());
  expect(memory.read()).toEqual({});
  memory.write({ "deploy vik": "block:1" });
  expect(memory.read()).toEqual({ "deploy vik": "block:1" });
});

test("a damaged file costs the memory and not the command", () => {
  const path = join(mkdtempSync(join(tmpdir(), "pane-")), "panes.json");
  for (const text of ["", "{", "[1]", "null", '{"deploy vik": 7}']) {
    writeFileSync(path, text);
    expect(fileMemory(path).read()).toEqual({});
  }
});
