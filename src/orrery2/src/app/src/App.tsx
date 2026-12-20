import { useEffect, useMemo, useState, type FormEvent, type JSX } from "react";
import { parseId, type Id } from "@orrery/facts";
import { mapOf, view, type Shown } from "@orrery/query";
import { ask, example } from "./ask";
import { Inspector } from "./Inspector";
import { MapCanvas } from "./MapCanvas";
import { notesFor, revWord, seenAgo } from "./health";
import { rolesAround } from "./roles";
import { parseHash, toHash, type Route } from "./route";
import { type Layer, useSnapshot, type Snapshot } from "./useSnapshot";

const NOTHING_EXTRA: Shown = {
  jobs: false,
  targets: false,
  ordering: false,
  quiet: false,
};
const SWITCHES: [keyof Shown, string][] = [
  ["jobs", "jobs that run once"],
  ["targets", "targets and sockets"],
  ["quiet", "units joined to nothing"],
  ["ordering", "ordering (after)"],
];

function age(at: string): string {
  const minutes = Math.max(
    0,
    Math.round((Date.now() - Date.parse(at)) / 60_000),
  );
  if (minutes < 120) return `${minutes} min old`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h old` : `${Math.round(hours / 24)} days old`;
}

function Empty(props: {
  title: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <main className="empty">
      <h1 className="wordmark">orrery</h1>
      <h2>{props.title}</h2>
      {props.children}
    </main>
  );
}

export function App(): JSX.Element {
  const loaded = useSnapshot("/snapshot.json");
  const [route, setRoute] = useState<Route>(() =>
    parseHash(window.location.hash),
  );
  useEffect(() => {
    const onHash = (): void => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (loaded.state === "loading")
    return (
      <Empty title="Reading the snapshot.">
        <p />
      </Empty>
    );
  if (loaded.state === "missing") {
    return (
      <Empty title="There is no snapshot to draw yet.">
        <p>Take one and hand it to the map:</p>
        <pre>
          orrery2 snapshot ~/path/to/flake{"\n"}orrery2 export ~/path/to/flake
          --out src/orrery2/src/app/public
        </pre>
      </Empty>
    );
  }
  if (loaded.state === "unreadable") {
    return (
      <Empty title="snapshot.json is there and cannot be read.">
        <p>
          {loaded.why}. Write a new one with <code>orrery2 export</code>.
        </p>
      </Empty>
    );
  }
  return <Fleet snapshot={loaded.snapshot} route={route} />;
}

function Fleet(props: { snapshot: Snapshot; route: Route }): JSX.Element {
  const { snapshot, route } = props;
  const v = useMemo(() => view(snapshot.facts), [snapshot]);
  const suggestion = useMemo(() => example(v), [v]);
  const fleet = useMemo(
    () => mapOf(v, { kind: "fleet" }, "runtime", NOTHING_EXTRA),
    [v],
  );
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState<string | null>(null);

  const go = (next: Route): void => {
    window.location.hash = toHash(next);
  };
  const select = (id: Id | null): void => {
    if (id === null) return go({ ...route, selected: null });
    // Selecting something on another host goes to that host, so the map and
    // the inspector are always about the same place.
    const host = parseId(id).host;
    go({
      ...route,
      selected: id,
      place: host === null ? route.place : { kind: "host", host },
    });
  };
  const onAsk = (event: FormEvent): void => {
    event.preventDefault();
    const asked = ask(v, typed);
    if (!asked.ok) return setRefused(asked.message);
    setRefused(null);
    select(asked.subject);
  };

  const hostName = route.place.kind === "host" ? route.place.host : null;
  const known =
    hostName === null || fleet.nodes.some((node) => node.label === hostName);
  const map = useMemo(
    () =>
      route.place.kind === "host"
        ? mapOf(
            v,
            route.place,
            route.lens,
            route.shown,
            route.selected ?? undefined,
            snapshot.comparison ?? undefined,
          )
        : fleet,
    [
      v,
      fleet,
      route.place,
      route.lens,
      route.shown,
      route.selected,
      snapshot.comparison,
    ],
  );
  const named = map.hidden.filter((entry) => entry.counts === "undefined");
  const seen = snapshot.layers.find(
    (layer): layer is Extract<Layer, { kind: "health" }> =>
      layer.kind === "health" && layer.host === hostName,
  );
  const roles = useMemo(
    () => rolesAround(v, route.selected),
    [v, route.selected],
  );
  const selectedKnown = route.selected !== null
                        && (v.about.has(route.selected) || v.pointingAt.has(route.selected));

  return (
    <div className="app">
      <header className="bar">
        <a className="wordmark" href="#/">
          orrery
        </a>
        <nav className="crumbs" aria-label="Where you are">
          <a href="#/">fleet</a>
          {hostName ? (
            <>
              <span aria-hidden="true">/</span>
              <span>{hostName}</span>
            </>
          ) : null}
        </nav>
        {hostName ? (
          <div className="lens" role="group" aria-label="Lens">
            {(["runtime", "declaration", "health", "deploy"] as const).map(
              (lens) => (
                <button
                  key={lens}
                  aria-pressed={route.lens === lens}
                  onClick={() => go({ ...route, lens })}
                >
                  {lens}
                </button>
              ),
            )}
          </div>
        ) : null}
        <form className="ask" onSubmit={onAsk}>
          <label htmlFor="ask">ask</label>
          <input
            id="ask"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={suggestion}
            spellCheck={false}
          />
        </form>
        {/* Two lines at most: the bar has room for no more. */}
        <div className="stamp">
          declared at{" "}
          {snapshot.dirty ? "an uncommitted tree" : revWord(snapshot.rev)}
          {" · "}
          {age(snapshot.at)}
          <br />
          {[
            route.lens === "deploy" && snapshot.comparison
              ? `a switch from ${revWord(snapshot.comparison.from.rev)}`
              : null,
            seen ? seenAgo(seen) : null,
          ].filter(Boolean)
           .join(" · ")}
        </div>
      </header>
      {refused ? (
        <p className="refusal" role="status">
          {refused}
        </p>
      ) : null}

      <nav className="rail" aria-label="Hosts">
        <div className="eyebrow">Hosts</div>
        {fleet.nodes.map((node) => (
          <a
            key={node.id}
            href={toHash({
              ...route,
              place: { kind: "host", host: node.label },
              selected: null,
            })}
            aria-current={node.label === hostName ? "page" : undefined}
          >
            <span>{node.label}</span>
            <span className="rail__count">
              {node.count}
              {node.detail ? " · incomplete" : ""}
            </span>
          </a>
        ))}
        {hostName ? (
          <>
            <div className="eyebrow rail__gap">Also draw</div>
            {SWITCHES.map(([name, label]) => {
              const left = map.hidden.find(
                (entry) => entry.toggle === name,
              )?.count;
              return (
                <label key={name} className="switch">
                  <input
                    type="checkbox"
                    checked={route.shown[name]}
                    onChange={() =>
                      go({
                        ...route,
                        shown: { ...route.shown, [name]: !route.shown[name] },
                      })
                    }
                  />
                  <span>{label}</span>
                  {left ? (
                    <span className="rail__count">{left} hidden</span>
                  ) : null}
                </label>
              );
            })}
            {/* The switches above already count what the flake defines. This is
                what it only names, which no switch label mentions. */}
            {named.length > 0 ? (
              <ul className="left-out" aria-label="Named here and not drawn">
                {named.map((entry) => (
                  <li key={entry.reason}>
                    <b>{entry.count}</b> {entry.reason}, under targets and
                    sockets
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="legend" aria-label="What the lines mean">
              <div>
                <span className="legend__line legend__line--hard" />
                carries a stop
              </div>
              <div>
                <span className="legend__line legend__line--soft" />
                wants, keeps running
              </div>
              <div>
                <span className="legend__line legend__line--order" />
                ordering only
              </div>
              <div>
                <span className="legend__key" />
                stops with the selection
              </div>
              <div>
                <span className="legend__key legend__key--needed" />
                the selection needs it
              </div>
              {route.lens === "deploy" ? (
                <>
                  <div>
                    <span className="legend__mark legend__mark--fail" />
                    stops, restarts or is taken down
                  </div>
                  <div>
                    <span className="legend__mark legend__mark--warn" />
                    reloads, keeps running, or is new
                  </div>
                  <div>
                    <span className="legend__mark legend__mark--guess" />
                    goes with another, itself unchanged
                  </div>
                </>
              ) : null}
              {route.lens === "health" ? (
                <>
                  <div>
                    <span className="legend__mark legend__mark--fail" />a check
                    about it fails
                  </div>
                  <div>
                    <span className="legend__mark legend__mark--warn" />a check
                    about it warns
                  </div>
                  <div>
                    <span className="legend__mark legend__mark--ok" />
                    its checks pass
                  </div>
                  <div>
                    <span className="legend__mark legend__mark--guess" />
                    matched by name, a guess
                  </div>
                </>
              ) : null}
            </div>
          </>
        ) : null}
      </nav>

      <main className="canvas">
        {!known ? (
          <div className="canvas__message">
            There is no host named {hostName} in this snapshot.{" "}
            <a href="#/">Back to the fleet.</a>
          </div>
        ) : hostName === null ? (
          <div className="hosts">
            {fleet.nodes.map((node) => (
              <a
                key={node.id}
                className="host"
                href={toHash({
                  ...route,
                  place: { kind: "host", host: node.label },
                })}
              >
                <span className="host__name">{node.label}</span>
                <span className="host__count">{node.count} units</span>
                {node.detail ? (
                  <span className="host__detail">{node.detail}</span>
                ) : null}
              </a>
            ))}
          </div>
        ) : (
          <>
            {map.notes.length > 0 ? (
              <div className="canvas__note">
                {notesFor(
                  map.notes,
                  route.lens,
                  snapshot.comparisonProblem,
                ).map((note) => (
                  <div key={note}>{note}</div>
                ))}
              </div>
            ) : null}
            {map.nodes.length === 0 ? (
              <div className="canvas__message">
                Nothing to draw with these switches. Turn one on in the rail.
              </div>
            ) : null}
            {/* Keyed by what is drawn, not by what is selected: a new picture
                is fitted to the window, and picking a unit leaves the view where it is. */}
            <MapCanvas
              key={toHash({ ...route, selected: null })}
              map={map}
              roles={roles}
              onSelect={select}
            />
          </>
        )}
      </main>

      {route.selected !== null ? (
        selectedKnown ? (
          <Inspector
            view={v}
            id={route.selected}
            onSelect={select}
            layers={snapshot.layers}
          />
        ) : (
          <aside className="inspector">
            <p className="inspector__note">
              Nothing in this snapshot is named {route.selected}.
            </p>
          </aside>
        )
      ) : (
        <aside className="inspector inspector--idle">
          <div className="eyebrow">Nothing selected</div>
          <p>
            Pick a unit on the map, or ask about one: <code>stops</code>,{" "}
            <code>needs</code>, <code>where</code>, or just its name.
          </p>
        </aside>
      )}
    </div>
  );
}
