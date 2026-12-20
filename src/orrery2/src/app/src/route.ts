import type { Id } from "@orrery/facts";
import type { Lens, Place, Shown } from "@orrery/query";

// Everything about what is on screen. It lives in the URL, so any view is a
// link, and back and forward work.
export interface Route {
  place: Place;
  lens: Lens;
  selected: Id | null;
  shown: Shown;
}

const SWITCHES = ["jobs", "targets", "ordering", "quiet"] as const;

export function parseHash(hash: string): Route {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const [pathPart = "", queryPart = ""] = raw.split("?");
  const params = new URLSearchParams(queryPart);
  const host = pathPart.split("/").filter(Boolean)[0];
  const asked = new Set((params.get("show") ?? "").split(","));
  return {
    place:
      host === undefined
        ? { kind: "fleet" }
        : { kind: "host", host: decodeURIComponent(host) },
    // An unknown lens or switch falls back. A bad link should show
    // something, not a blank page.
    lens: params.get("lens") === "declaration" ? "declaration" : "runtime",
    selected: params.get("sel"),
    shown: Object.fromEntries(
      SWITCHES.map((name) => [name, asked.has(name)]),
    ) as unknown as Shown,
  };
}

export function toHash(route: Route): string {
  const path =
    route.place.kind === "fleet"
      ? "#/"
      : `#/${encodeURIComponent(route.place.host)}`;
  const params = new URLSearchParams();
  if (route.lens !== "runtime") params.set("lens", route.lens);
  if (route.selected) params.set("sel", route.selected);
  const shown = SWITCHES.filter((name) => route.shown[name]);
  if (shown.length > 0) params.set("show", shown.join(","));
  const query = params.toString().replace(/%2C/g, ",");
  return query ? `${path}?${query}` : path;
}
