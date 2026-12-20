import { describe, expect, it } from "vitest";
import { checkFact, hostId, unitId } from "../facts";
import { extract, type Deps } from "./extract";
import { NixError } from "./nix";

const SYSTEMD = {
  services: {
    app: {
      description: "the app",
      wantedBy: [],
      requiredBy: [],
      after: [],
      requires: ["db.service"],
      wants: [],
      bindsTo: [],
      partOf: [],
      restartIfChanged: true,
      stopIfChanged: true,
      reloadIfChanged: false,
      exec: "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-app/bin/app --key /run/secrets/app_key",
      user: "app",
      type: null,
    },
  },
  timers: {},
  targets: {},
  sockets: {},
  fingerprints: { "app.service": "f1" },
};
const PROVENANCE = {
  services: [
    {
      file: "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-source/nix/nixos/app.nix",
      names: ["app"],
    },
  ],
  timers: [],
};

function deps(over: Partial<Deps> = {}): Deps & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    hosts: async () => [
      { name: "vik", kind: "nixos" },
      { name: "box", kind: "nixos" },
      { name: "martinez", kind: "darwin" },
    ],
    metadata: async () => ({ revision: "abc123", locks: { nodes: {} } }),
    evaluate: async (_flake, attr) => {
      asked.push(attr);
      if (attr.includes('"box"') && attr.endsWith("config.systemd"))
        throw new NixError("eval-error", "boom", attr, "error: secret detail");
      if (attr.endsWith("config.launchd"))
        return { daemons: {}, agents: {}, user: {} };
      if (attr.endsWith("config.home-manager.users")) return { someone: {} };
      return attr.endsWith("options.systemd") ? PROVENANCE : SYSTEMD;
    },
    now: () => new Date("2026-12-20T02:00:00Z"),
    log: () => {},
    ...over,
  };
}

describe("extract", () => {
  it("asks each rule's projection of each host it is for, by the rule's own root and attribute", async () => {
    const d = deps();
    await extract("/Users/someone/code/fleet/nix", d);
    expect(d.asked.sort()).toEqual([
      'darwinConfigurations."martinez".config.home-manager.users',
      'darwinConfigurations."martinez".config.launchd',
      'nixosConfigurations."box".config.systemd',
      'nixosConfigurations."box".options.systemd',
      'nixosConfigurations."vik".config.systemd',
      'nixosConfigurations."vik".options.systemd',
    ]);
  });

  it("says what platform each host is", async () => {
    const snapshot = await extract(".", deps());
    expect(
      snapshot.facts.filter((f) => f.predicate === "platform")
                    .map((f) => [f.subject, f.object]),
    ).toEqual([
      [hostId("box"), "nixos"],
      [hostId("martinez"), "darwin"],
      [hostId("vik"), "nixos"],
    ]);
  });

  it("stamps the snapshot with the revision and the moment, and scrubs the flake it was pointed at", async () => {
    const snapshot = await extract("/Users/someone/code/fleet/nix", deps());
    expect([snapshot.rev, snapshot.dirty, snapshot.at, snapshot.flake]).toEqual(
      ["abc123", false, "2026-12-20T02:00:00.000Z", "~/code/fleet/nix"],
    );
    expect(
      snapshot.facts.every(
        (f) => f.source.kind === "declared" && f.source.rev === "abc123",
      ),
    ).toBe(true);
  });

  it("names a dirty tree by the hash of its contents, and says it is dirty", async () => {
    const snapshot = await extract(
      ".",
      deps({
        metadata: async () => ({
          dirtyRevision: "abc123-dirty",
          locked: { narHash: "sha256-Qm9vIGJhciBiYXogcXV4IHF1dXggY29yZ2U=" },
          locks: { nodes: {} },
        }),
      }),
    );
    expect(snapshot.dirty).toBe(true);
    expect(snapshot.rev).toMatch(/^dirty-[0-9a-f]{16}$/);
  });

  it("keeps the hosts that evaluated when one does not, and says which rule was skipped and why", async () => {
    const snapshot = await extract(".", deps());
    expect(
      snapshot.facts.some(
        (f) => f.subject === unitId("vik", "app.service")
               && f.predicate === "requires",
      ),
    ).toBe(true);
    expect(snapshot.facts.filter((f) => f.predicate === "skipped")).toEqual([
      {
        subject: hostId("box"),
        predicate: "skipped",
        object: "units: eval-error",
        source: { kind: "declared", rev: "abc123" },
      },
    ]);
    // The error's own text may quote anything, so only its kind is kept.
    expect(JSON.stringify(snapshot)).not.toContain("secret detail");
  });

  it("introduces every host, and writes nothing a snapshot may not hold", async () => {
    const snapshot = await extract(".", deps());
    expect(
      snapshot.facts.filter((f) => f.predicate === "is" && f.object === "host")
                    .map((f) => f.subject)
                    .sort(),
    ).toEqual([hostId("box"), hostId("martinez"), hostId("vik")]);
    const text = JSON.stringify(snapshot);
    expect(text).not.toMatch(/\/nix\/store\/[0-9a-z]{32}/);
    expect(text).not.toContain("app_key");
    expect(
      snapshot.facts.find((f) => f.predicate === "declared-in")?.object,
    ).toBe("module:nix/nixos/app.nix");
    expect(
      snapshot.facts.map(checkFact).filter((problem) => problem !== null),
    ).toEqual([]);
  });

  it("writes facts in one order whatever order the hosts answered in", async () => {
    const forward = await extract(".", deps());
    const backward = await extract(
      ".",
      deps({
        hosts: async () => [
          { name: "martinez", kind: "darwin" },
          { name: "box", kind: "nixos" },
          { name: "vik", kind: "nixos" },
        ],
      }),
    );
    expect(backward.facts).toEqual(forward.facts);
  });
});
