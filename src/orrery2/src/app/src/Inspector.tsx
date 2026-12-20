import type { JSX } from "react";
import { isId, parseId, type Id } from "@orrery/facts";
import { healthOf, needs, show, stops, where, type View } from "@orrery/query";
import { ago } from "./health";
import type { Layer } from "./useSnapshot";

// "bus / bus-drain lag": the doctor's section, then what it asks.
function checkName(check: Id): string {
  const name = parseId(check).name;
  const slash = name.indexOf("/");
  return `${name.slice(0, slash)} / ${name.slice(slash + 1)}`;
}

const nameOf = (value: unknown): string =>
  isId(value) ? parseId(value).name : String(value);

function Linked(props: {
  value: unknown;
  onSelect: (id: Id) => void;
}): JSX.Element {
  const { value, onSelect } = props;
  if (!isId(value)) return <span>{String(value)}</span>;
  return (
    <button className="link" onClick={() => onSelect(value)}>
      {nameOf(value)}
    </button>
  );
}

function Section(props: {
  title: string;
  empty: string;
  count: number;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <section className="inspector__section">
      <h3 className="eyebrow">{props.title}</h3>
      {props.count === 0 ? (
        <p className="inspector__empty">{props.empty}</p>
      ) : (
        props.children
      )}
    </section>
  );
}

// `show`, `stops`, `needs` and `where`, rendered. Every row here is a row the
// command line would print for the same question.
export function Inspector(props: {
  view: View;
  id: Id;
  onSelect: (id: Id) => void;
  layers: Layer[];
}): JSX.Element {
  const { view, id, onSelect, layers } = props;
  const { host, name, kind } = parseId(id);
  const shown = show(view, id);
  const said = shown.rows.filter((row) => row.direction === "out");
  const attributes = said.filter(
    (row) => !isId(row.object) || row.predicate === "on",
  );
  const relations = said.filter(
    (row) => isId(row.object)
             && row.predicate !== "on"
             && row.predicate !== "declared-in",
  );
  const others = shown.rows.filter(
    (row) => row.direction === "in" && row.predicate !== "declared-in",
  );
  const down = stops(view, id);
  const up = needs(view, id);
  const declared = where(view, id);
  const health = healthOf(view, id);
  const watched = layers.some(
    (layer) => layer.kind === "health" && layer.host === host,
  );
  const notes = (view.about.get(id) ?? []).filter(
    (fact) => fact.predicate === "note" && fact.source.kind === "noted",
  );
  const description = attributes.find(
    (row) => row.predicate === "description",
  )?.object;

  return (
    <aside className="inspector">
      <header>
        <div className="eyebrow">
          {attributes.find((row) => row.predicate === "is")?.object ?? kind}
          {host ? ` · ${host}` : ""}
        </div>
        <h2 className="inspector__title">{name}</h2>
        {description ? (
          <p className="inspector__description">{String(description)}</p>
        ) : null}
        {shown.notes.map((note) => (
          <p key={note} className="inspector__note">
            {note}
          </p>
        ))}
      </header>

      {kind === "unit" ? (
        <Section
          title="What a doctor saw"
          empty={
            watched
              ? "No check is about it. That is unknown, not fine."
              : `No doctor run for ${host ?? "this host"} is in this file. Export with --health ${host ?? "host"}=<sink file>.`
          }
          count={health.checks.length}
        >
          <ul className="rows">
            {health.checks.map((row) => (
              <li key={row.check}>
                <span>
                  <b className={`status status--${row.status}`}>{row.status}</b>{" "}
                  {checkName(row.check)}
                </span>
                <span className="rows__why">
                  {row.inferred ? "matched by name, " : ""}seen {ago(row.at)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section
        title="Notes"
        empty="Nobody has written about it."
        count={notes.length}
      >
        <ul className="rows">
          {notes.map((fact) => (
            <li
              key={`${String(fact.object)}${fact.source.kind === "noted" ? fact.source.at : ""}`}
            >
              <span>{String(fact.object)}</span>
              <span className="rows__why">
                {fact.source.kind === "noted"
                  ? `${fact.source.by}, ${ago(fact.source.at)}`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      </Section>
      <p className="inspector__hint">
        To add one:{" "}
        <code>
          orrery2 note {host ? `${host}/` : ""}
          {name} &quot;what you know&quot; --notes &lt;file&gt;
        </code>
      </p>

      <Section
        title="Stopping this also stops"
        empty="Nothing requires, binds to or is part of it."
        count={down.rows.length}
      >
        <ul className="rows">
          {down.rows.map((row) => (
            <li key={row.unit}>
              <Linked value={row.unit} onSelect={onSelect} />
              <span className="rows__why">
                {row.via} {nameOf(row.through)}
              </span>
            </li>
          ))}
        </ul>
      </Section>
      {down.notes.map((note) => (
        <p key={note} className="inspector__note">
          {note}
        </p>
      ))}

      <Section
        title="It stops if any of these stop"
        empty="It requires nothing."
        count={up.rows.length}
      >
        <ul className="rows">
          {up.rows.map((row) => (
            <li key={row.unit}>
              <Linked value={row.unit} onSelect={onSelect} />
              <span className="rows__why">
                {nameOf(row.through)} {row.via} it
              </span>
            </li>
          ))}
        </ul>
      </Section>
      {up.notes.map((note) => (
        <p key={note} className="inspector__note">
          {note}
        </p>
      ))}

      <Section
        title="Declared in"
        empty={declared.notes[0] ?? "Unknown."}
        count={declared.rows.length}
      >
        <ul className="rows">
          {declared.rows.map((row) => (
            <li key={row.module}>
              <Linked value={row.module} onSelect={onSelect} />
              {row.alsoDeclares.length > 0 ? (
                <span className="rows__why">
                  also declares {row.alsoDeclares.length} more
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>

      <Section
        title="What it says of itself"
        empty="Nothing."
        count={attributes.length + relations.length}
      >
        <dl className="facts">
          {[
            ...attributes.filter(
              (row) =>
                row.predicate !== "description" && row.predicate !== "is",
            ),
            ...relations,
          ].map((row, at) => (
            <div key={`${row.predicate}-${at}`} className="facts__row">
              <dt>{row.predicate}</dt>
              <dd>
                <Linked value={row.object} onSelect={onSelect} />
                <span className={`source source--${row.source}`}>
                  {row.source}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section
        title="What others say of it"
        empty="Nothing points at it."
        count={others.length}
      >
        <dl className="facts">
          {others.map((row, at) => (
            <div key={`${row.predicate}-${at}`} className="facts__row">
              <dt>{row.predicate}</dt>
              <dd>
                <Linked value={row.object} onSelect={onSelect} />
                <span className={`source source--${row.source}`}>
                  {row.source}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </Section>
    </aside>
  );
}
