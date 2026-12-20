import { describe, expect, it } from "vitest";
import { parseHash, toHash, type Route } from "./route";

const HOME: Route = {
  place: { kind: "fleet" },
  lens: "runtime",
  selected: null,
  shown: { jobs: false, targets: false, ordering: false, quiet: false },
};

describe("the URL is the state", () => {
  it("reads an empty hash as the fleet, runtime lens, nothing extra shown", () => {
    expect(parseHash("")).toEqual(HOME);
    expect(parseHash("#/")).toEqual(HOME);
  });

  it("reads a host, a lens, a selection and what is shown", () => {
    expect(
      parseHash(
        "#/vik?lens=declaration&sel=unit%3Avik%2Fcaddy.service&show=jobs,quiet",
      ),
    ).toEqual({
      place: { kind: "host", host: "vik" },
      lens: "declaration",
      selected: "unit:vik/caddy.service",
      shown: { jobs: true, targets: false, ordering: false, quiet: true },
    });
  });

  it("round-trips every view, and writes nothing for a default", () => {
    const view: Route = {
      place: { kind: "host", host: "vik" },
      lens: "declaration",
      selected: "unit:vik/a b.service",
      shown: { jobs: true, targets: true, ordering: false, quiet: false },
    };
    expect(parseHash(toHash(view))).toEqual(view);
    expect(toHash(HOME)).toBe("#/");
    expect(toHash({ ...HOME, place: { kind: "host", host: "vik" } })).toBe(
      "#/vik",
    );
  });

  // A bad link should show something, not a blank page.
  it("falls back on a lens or a switch it does not know", () => {
    expect(parseHash("#/vik?lens=sideways&show=jobs,everything")).toEqual({
      ...HOME,
      place: { kind: "host", host: "vik" },
      shown: { ...HOME.shown, jobs: true },
    });
  });
});
