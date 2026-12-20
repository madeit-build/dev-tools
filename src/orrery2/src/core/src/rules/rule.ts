import type { Fact } from "../facts";

// What a rule asks Nix for: an attribute under one host's config or options,
// and a narrow function applied to it inside Nix. Narrow on purpose: an
// evaluated config is a graph of thunks and derivations, not a document, and
// dumping a whole service fails with "cannot coerce a list to a string".
export interface Projection {
  root: "config" | "options";
  attr: string;
  apply: string;
}

// A rule declares what it reads and turns the answer into facts. Pure: the
// same answer always gives the same facts, in the same order.
export interface Rule<Raw> {
  name: string;
  platform: "nixos" | "darwin";
  reads: Projection;
  derive(host: string, raw: Raw, rev: string): Fact[];
}
