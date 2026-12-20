import type { Fact } from "../facts";

// What a rule asks Nix for: an attribute under one host's config or options,
// and a narrow function applied to it inside Nix. Narrow on purpose: an
// evaluated config is a graph of thunks and derivations, not a document, and
// dumping a whole service fails with "cannot coerce a list to a string".
export interface Projection {
  root: "config" | "options";
  // Empty for the root itself, when a rule reads across several attributes.
  attr: string;
  apply: string;
}

// A rule declares what it reads and turns the answer into facts. Pure: the
// same answer always gives the same facts, in the same order.
//
// `flakePath` is where the flake's own source sits in the store, when that
// is known. A rule needs it only to tell a file of this flake from a file
// that came in through an input.
export interface Rule<Raw> {
  name: string;
  platform: "nixos" | "darwin";
  reads: Projection;
  derive(
    host: string,
    raw: Raw,
    rev: string,
    flakePath?: string | null,
  ): Fact[];
}
