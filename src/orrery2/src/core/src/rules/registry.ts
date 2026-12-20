import { homeAgentsRule, launchdRule } from "./launchd";
import type { Rule } from "./rule";
import { provenanceRule } from "./provenance";
import { unitsRule } from "./units";

// Every rule the extractor runs. Adding a kind of fact is adding a rule here;
// nothing calls a rule by name.
export const RULES: Rule<never>[] = [
  unitsRule,
  provenanceRule,
  launchdRule,
  homeAgentsRule,
] as Rule<never>[];
