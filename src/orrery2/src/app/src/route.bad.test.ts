// A bad link should show something, never a blank page.
import { describe, expect, it } from "vitest";
import { parseHash } from "./route";

describe("a link that is not quite right", () => {
  it("drops a selection that is not an id", () => {
    for (const hash of [
      "#/vik?sel=garbage",
      "#/vik?sel=unit:nohost",
      "#/vik?sel=bogus:x/y",
      "#/vik?sel=",
    ]) {
      expect([hash, parseHash(hash).selected]).toEqual([hash, null]);
    }
    expect(parseHash("#/vik?sel=unit%3Avik%2Fa.service").selected).toBe(
      "unit:vik/a.service",
    );
  });

  it("reads a host it cannot decode as the text it was given", () => {
    expect(parseHash("#/%").place).toEqual({ kind: "host", host: "%" });
    expect(parseHash("#/a%2Fb").place).toEqual({ kind: "host", host: "a/b" });
  });
});
