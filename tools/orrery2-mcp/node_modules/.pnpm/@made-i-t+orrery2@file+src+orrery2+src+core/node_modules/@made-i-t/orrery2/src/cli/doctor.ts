import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cleanFlakeRef, printable } from "../facts";
import { discoverHosts, type HostRef } from "../extract/discover";
import type { Snapshot } from "../extract/extract";
import { flakeMetadata, nixEval, type FlakeMetadata } from "../extract/nix";
import { loadSnapshot, stateDir } from "../store/store";

export interface DoctorDeps {
  nixVersion(): Promise<string>;
  metadata(flakeRef: string): Promise<FlakeMetadata>;
  hosts(flakeRef: string): Promise<HostRef[]>;
  // Evaluates one cheap attribute of one host, to prove evaluation works.
  probe(flakeRef: string, host: HostRef): Promise<string>;
  newest(flakeRef: string): Promise<Snapshot | null>;
  now(): Date;
}

const ROOTS = {
  nixos: "nixosConfigurations",
  darwin: "darwinConfigurations",
} as const;

export const SYSTEM: DoctorDeps = {
  nixVersion: async () =>
    (await promisify(execFile)("nix", ["--version"])).stdout.trim(),
  metadata: (flakeRef) => flakeMetadata(flakeRef),
  hosts: (flakeRef) => discoverHosts(flakeRef),
  probe: (flakeRef, host) =>
    nixEval<string>(
      flakeRef,
      `${ROOTS[host.kind]}."${host.name}".config.networking.hostName`,
    ),
  newest: (flakeRef) => loadSnapshot(stateDir(process.env, flakeRef)),
  now: () => new Date(),
};

const minutes = (from: string, now: Date): number =>
  Math.max(0, Math.round((now.getTime() - Date.parse(from)) / 60_000));

// The things most likely to be wrong, in the order they most often are. The
// first four each make the rest meaningless, so the run stops at the first
// that fails. A stale or absent snapshot is a warning: it is the normal state
// of a tree that has just changed.
export async function doctor(
  flakeRef: string,
  deps: DoctorDeps = SYSTEM,
  print: (line: string) => void = console.log,
): Promise<number> {
  // Host names, revisions and error text all come from outside this program.
  const say = (line: string): void => {
    print(printable(line));
  };
  const ok = (what: string, detail: string): void => {
    say(`ok    ${what}: ${detail}`);
  };
  const fail = (what: string, detail: string): number => {
    say(`FAIL  ${what}: ${detail}`);
    return 1;
  };

  try {
    ok("nix on PATH", await deps.nixVersion());
  } catch {
    return fail(
      "nix on PATH",
      "nix did not run. Install Nix, or open a shell that has it on PATH.",
    );
  }

  let metadata: FlakeMetadata;
  try {
    metadata = await deps.metadata(flakeRef);
    ok(
      "flake resolves",
      metadata.revision
        ? `at ${metadata.revision.slice(0, 7)}`
        : "an uncommitted tree",
    );
  } catch {
    return fail(
      "flake resolves",
      `${cleanFlakeRef(flakeRef)} did not resolve. Point at the directory that holds flake.nix, which is not always the repository root.`,
    );
  }

  let hosts: HostRef[];
  try {
    hosts = await deps.hosts(flakeRef);
    ok(
      "hosts discoverable",
      hosts.map((host) => `${host.name} (${host.kind})`).join(", "),
    );
  } catch {
    return fail(
      "hosts discoverable",
      "the flake has no nixosConfigurations or darwinConfigurations. Run 'nix flake show' on it to see what it exposes.",
    );
  }

  try {
    await deps.probe(flakeRef, hosts[0]!);
    ok("probe evaluation", `${hosts[0]!.name} evaluates`);
  } catch {
    return fail(
      "probe evaluation",
      `${hosts[0]!.name} did not evaluate. Run 'nix eval' on its config.networking.hostName to see the error.`,
    );
  }

  try {
    const snapshot = await deps.newest(flakeRef);
    if (snapshot === null) {
      say("warn  newest snapshot: none yet. Run: orrery2 snapshot <flake>");
      return 0;
    }
    const named = `${snapshot.dirty ? snapshot.rev : snapshot.rev.slice(0, 7)}, ${minutes(snapshot.at, deps.now())} minutes old`;
    if (metadata.revision === snapshot.rev)
      ok("newest snapshot", `${named}, matches the tree`);
    else
      say(
        `warn  newest snapshot: ${named}, and the tree is at ${metadata.revision ? metadata.revision.slice(0, 7) : "uncommitted work"}. Run: orrery2 snapshot <flake>`,
      );
    return 0;
  } catch (error) {
    return fail(
      "newest snapshot",
      error instanceof Error ? error.message : String(error),
    );
  }
}
