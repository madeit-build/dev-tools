import { resolve } from "node:path";
import { cleanFlakeRef } from "../facts";

export type ChosenBy = "named" | "environment" | "directory";
export interface Choice {
  ref: string;
  by: ChosenBy;
}

// A setting nobody filled reaches a program as nothing, as blanks, or as the
// placeholder itself, depending on who started it. All three are no setting.
export function filled(setting: string | undefined): string | null {
  const value = setting?.trim() ?? "";
  return value === "" || value.startsWith("${") ? null : value;
}

export function configuredFlake(
  argument: string | undefined,
  env: Record<string, string | undefined>,
): string | null {
  return filled(argument) ?? filled(env.ORRERY_FLAKE);
}

// The setting comes before the directory, so an answer does not change with
// where the asker happens to stand.
export function chooseFlake(
  named: string | undefined,
  env: Record<string, string | undefined>,
): Choice {
  if (named !== undefined) return { ref: named, by: "named" };
  const configured = configuredFlake(undefined, env);
  return configured === null
    ? { ref: ".", by: "directory" }
    : { ref: configured, by: "environment" };
}

// The flake as a person reads it: "." says nothing about which directory.
export const flakeName = (choice: Choice): string =>
  cleanFlakeRef(choice.by === "directory" ? resolve(choice.ref) : choice.ref);

export const CHOSEN_BY: Record<ChosenBy, string> = {
  named: "--flake",
  environment: "ORRERY_FLAKE",
  directory: "the current directory; no --flake, and ORRERY_FLAKE is not set",
};

export const noFlake = (choice: Choice): string =>
  `no flake was named, and the current directory, ${flakeName(choice)}, has no flake.nix. Name the fleet's flake with --flake <ref>, or set ORRERY_FLAKE.\n`;

export function noSnapshot(choice: Choice): string {
  const ref = cleanFlakeRef(choice.ref);
  const take = `Take one with: orrery2 snapshot ${ref}`;
  switch (choice.by) {
    case "named":
      return `no snapshot for ${ref} yet. ${take}\n`;
    case "environment":
      return `no snapshot for ${ref}, set by ORRERY_FLAKE, yet. ${take}\n`;
    case "directory":
      return `no snapshot for the current directory, ${flakeName(choice)}, yet. ${take} To ask about another flake, use --flake <ref> or set ORRERY_FLAKE.\n`;
  }
}
