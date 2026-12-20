import { describe, expect, it } from "vitest";
import { doctor, type DoctorDeps } from "./doctor";

const healthy: DoctorDeps = {
  nixVersion: async () => "nix (Nix) 2.35.6",
  metadata: async () => ({ revision: "abc1234def", locks: { nodes: {} } }),
  hosts: async () => [
    { name: "vik", kind: "nixos" },
    { name: "martinez", kind: "darwin" },
  ],
  probe: async () => "vik",
  newest: async () => ({
    rev: "abc1234def",
    dirty: false,
    flake: "x",
    at: "2026-12-20T01:00:00.000Z",
    facts: [],
  }),
  now: () => new Date("2026-12-20T01:30:00.000Z"),
};

async function lines(
  deps: Partial<DoctorDeps>,
): Promise<{ status: number; said: string[] }> {
  const said: string[] = [];
  const status = await doctor("../nix", { ...healthy, ...deps }, (line) => {
    said.push(line);
  });
  return { status, said };
}

describe("doctor", () => {
  it("checks the things most likely to be wrong, in the order they most often are", async () => {
    const { status, said } = await lines({});
    expect(status).toBe(0);
    expect(said).toEqual([
      "ok    nix on PATH: nix (Nix) 2.35.6",
      "ok    flake resolves: at abc1234",
      "ok    hosts discoverable: vik (nixos), martinez (darwin)",
      "ok    probe evaluation: vik evaluates",
      "ok    newest snapshot: abc1234, 30 minutes old, matches the tree",
    ]);
  });

  it("stops at the first thing that makes the rest meaningless, and says what to try", async () => {
    const { status, said } = await lines({
      nixVersion: async () => {
        throw new Error("ENOENT");
      },
    });
    expect(status).toBe(1);
    expect(said).toEqual([
      "FAIL  nix on PATH: nix did not run. Install Nix, or open a shell that has it on PATH.",
    ]);
  });

  it("names a flake that does not resolve without repeating a credential in it", async () => {
    const said: string[] = [];
    const status = await doctor(
      "git+https://tok3n@example.test/fleet",
      {
        ...healthy,
        metadata: async () => {
          throw new Error("nope");
        },
      },
      (line) => {
        said.push(line);
      },
    );
    expect(status).toBe(1);
    expect(said[1]).toBe(
      "FAIL  flake resolves: git+https://<redacted>@example.test/fleet did not resolve. Point at the directory that holds flake.nix, which is not always the repository root.",
    );
  });

  it("says a snapshot is behind the tree, and that there is none, without failing", async () => {
    const behind = await lines({
      metadata: async () => ({ revision: "fff9999000", locks: { nodes: {} } }),
    });
    expect([behind.status, behind.said[4]]).toEqual([
      0,
      "warn  newest snapshot: abc1234, 30 minutes old, and the tree is at fff9999. Run: orrery2 snapshot <flake>",
    ]);
    const none = await lines({ newest: async () => null });
    expect([none.status, none.said[4]]).toEqual([
      0,
      "warn  newest snapshot: none yet. Run: orrery2 snapshot <flake>",
    ]);
  });

  // A host's name is an attribute name in somebody's flake, so it is text we did not write.
  it("prints a host's name without letting it drive the terminal", async () => {
    const { said } = await lines({
      hosts: async () => [{ name: "vik\u001b[2J\u0007", kind: "nixos" }],
    });
    expect(said[2]).toBe("ok    hosts discoverable: vik?[2J? (nixos)");
    expect(said[3]).toBe("ok    probe evaluation: vik?[2J? evaluates");
    expect(said.join("\n")).not.toMatch(
      /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/,
    );
  });

  it("fails when a snapshot is there and cannot be read", async () => {
    const { status, said } = await lines({
      newest: async () => {
        throw new Error(
          "/state/x.jsonl is not a snapshot orrery can read: line 2: not JSON.",
        );
      },
    });
    expect(status).toBe(1);
    expect(said[4]).toBe(
      "FAIL  newest snapshot: /state/x.jsonl is not a snapshot orrery can read: line 2: not JSON.",
    );
  });
});
