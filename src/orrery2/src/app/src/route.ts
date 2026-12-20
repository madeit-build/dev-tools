import { isId, type Id } from "@orrery/facts";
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

// A stray % is not a valid escape. The text as given beats an exception: the
// app then says there is no host by that name.
function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function lensOf(asked: string | null): Lens {
  return asked === "declaration" || asked === "health" || asked === "deploy"
    ? asked
    : "runtime";
}

function selection(asked: string | null): Id | null {
  return asked !== null && isId(asked) ? asked : null;
}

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
        : { kind: "host", host: decoded(host) },
    // An unknown lens or switch falls back. A bad link should show
    // something, not a blank page.
    lens: lensOf(params.get("lens")),
    // Only something that can be an id. Everything downstream parses it, and
    // a mistyped link must not be the thing that blanks the page.
    selected: selection(params.get("sel")),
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
