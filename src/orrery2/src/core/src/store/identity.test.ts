// Snapshots of one flake at different revisions belong side by side, or
// `diff` cannot find the other one. The real fleet showed they did not.
import { describe, expect, it } from "vitest";
import { stateDir } from "./store";

const env = { XDG_STATE_HOME: "/state" };
const dir = (ref: string) => stateDir(env, ref);

describe("where a flake's snapshots are kept", () => {
  it("does not depend on which revision or branch of it was asked for", () => {
    const base = dir("git+file:///repo?dir=nix");
    expect(dir("git+file:///repo?dir=nix&rev=abc")).toBe(base);
    expect(dir("git+file:///repo?rev=abc&dir=nix")).toBe(base);
    expect(dir("git+file:///repo?dir=nix&ref=refs/remotes/origin/main")).toBe(
      base,
    );
    expect(dir("github:owner/repo?ref=main")).toBe(dir("github:owner/repo"));
  });

  it("still tells two flakes apart, and two directories of one repository", () => {
    expect(dir("git+file:///repo?dir=nix")).not.toBe(
      dir("git+file:///other?dir=nix"),
    );
    expect(dir("git+file:///repo?dir=nix")).not.toBe(
      dir("git+file:///repo?dir=lib"),
    );
    expect(dir("git+file:///repo?dir=nix")).not.toBe(dir("git+file:///repo"));
  });

  it("does not depend on the directory a URL was typed in, and does for a path", () => {
    const here = process.cwd();
    try {
      const first = [dir("github:owner/repo"), dir("./flake")];
      process.chdir("/");
      expect(dir("github:owner/repo")).toBe(first[0]);
      expect(dir("./flake")).not.toBe(first[1]);
    } finally {
      process.chdir(here);
    }
  });
});
