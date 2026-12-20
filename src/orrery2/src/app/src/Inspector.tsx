import type { JSX } from "react";
import { isId, parseId, type Id } from "@orrery/facts";
import { needs, show, stops, where, type View } from "@orrery/query";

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
}): JSX.Element {
  const { view, id, onSelect } = props;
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
