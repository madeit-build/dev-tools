// Command lines a fresh review found answered wrongly instead of refused.
import { describe, expect, it } from "vitest";
import { parseArgs } from "./cli";

describe("parseArgs", () => {
  it("refuses a second thing to ask about, so a typo is not answered as a question about a host", () => {
    expect(parseArgs(["stops", "ok", "a"])).toBe(
      "stops takes one thing to ask about, and got 2",
    );
  });

  it("says a flag needs its value", () => {
    expect(parseArgs(["stops", "x", "--flake"])).toBe("--flake needs a value");
  });

  it("refuses --fresh with --rev, since one asks about the tree and the other about the past", () => {
    expect(parseArgs(["stops", "x", "--fresh", "--rev", "abc"])).toBe(
      "--fresh evaluates the tree as it stands, so it cannot be combined with --rev",
    );
  });
});
