// The README's own flow: snapshot a past revision by URL, then ask from the
// checkout by path. A review found those landing in two places.
import { describe, expect, it } from "vitest";
import { stateDir } from "./store";

const dir = (ref: string) => stateDir({ XDG_STATE_HOME: "/state" }, ref);

describe("one flake, however it is named", () => {
  it("is the same by path, by path: and by git+file: with a dir", () => {
    const byPath = dir("/repo/nix");
    expect(dir("git+file:///repo?dir=nix&rev=abc")).toBe(byPath);
    expect(dir("git+file:///repo?ref=main&dir=nix")).toBe(byPath);
    expect(dir("path:/repo/nix")).toBe(byPath);
    expect(dir("/repo/nix/")).toBe(byPath);
    expect(dir("git+file:///repo/nix")).toBe(byPath);
  });

  it("resolves a relative path: like any other relative path", () => {
    expect(dir("path:.")).toBe(dir("."));
    expect(dir("path:./nix")).toBe(dir("./nix"));
  });

  it("is the same with or without a fragment or a trailing slash, for a URL", () => {
    expect(dir("github:o/r?rev=a#h")).toBe(dir("github:o/r"));
    expect(dir("github:o/r/")).toBe(dir("github:o/r"));
    expect(dir("github:o/r")).not.toBe(dir("github:o/other"));
  });
});
