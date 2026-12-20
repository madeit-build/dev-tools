import type { Id } from "@orrery/facts";
import { needs, stops, type View } from "@orrery/query";

export type Role = "selected" | "stops" | "needed";

// What selecting one unit says about the others: which would stop with it,
// and which it stops with. The same two queries the command line runs, so
// the map and `orrery2 stops` cannot disagree.
export function rolesAround(v: View, selected: Id | null): Map<Id, Role> {
  const roles = new Map<Id, Role>();
  if (selected === null) return roles;
  for (const row of needs(v, selected).rows) roles.set(row.unit, "needed");
  for (const row of stops(v, selected).rows) roles.set(row.unit, "stops");
  roles.set(selected, "selected");
  return roles;
}
