import { type Entry, parseEntry, printable } from "./journal.js";

export interface Look {
  readonly run: string | undefined;
  readonly since: number | undefined;
  /** The host's own clock, so a Mac whose clock is off does not ask for the wrong lines. */
  readonly now: number;
}
export type Stream = { readonly since: number } | { readonly after: string };
export type Outcome = "worked" | "lost";

export interface Watched {
  readonly target: string;
  readonly unit: string;
  readonly from: string;
}

export interface World {
  look(): Promise<Look | undefined>;
  stream(where: Stream): AsyncIterable<string>;
  say(line: string): void;
  sleep(ms: number): Promise<void>;
  now(): number;
}

const RETRY_MS = 3_000;
// A connection that ends sooner than this without a line of log is a refusal, not contact.
const HELD_MS = 5_000;

export async function followDeploys(
  watched: Watched,
  world: World,
  limits: { patienceMs: number },
): Promise<Outcome> {
  const { target, unit, from } = watched;
  const { say } = world;
  let lastContact = world.now();
  const outOfPatience = (): boolean =>
    world.now() - lastContact >= limits.patienceMs;
  const lost = (): Outcome => {
    say(
      `pane: gave up on reaching ${from}. That says nothing about the deploy itself. Try: pane doctor`,
    );
    return "lost";
  };

  let look = await world.look();
  if (look === undefined) say(`pane: no answer from ${from} yet, still trying`);
  while (look === undefined) {
    if (outOfPatience()) return lost();
    await world.sleep(RETRY_MS);
    look = await world.look();
  }
  lastContact = world.now();

  say(
    `pane: watching ${unit} on ${from}, ${look.run === undefined ? "not running yet, waiting for the next deploy" : "running now"}`,
  );
  let run = look.run;
  let where: Stream = { since: look.since ?? look.now };
  let dropped = false;

  const show = (entry: Entry): Outcome | undefined => {
    if (run === undefined && entry.begins) run = entry.run;
    if (entry.run !== run) return undefined;
    if (entry.result === undefined) {
      say(printable(entry.text));
      return undefined;
    }
    run = undefined;
    if (entry.result === "done") {
      say(`pane: the ${target} deploy worked`);
      return "worked";
    }
    say(
      `pane: the ${target} deploy FAILED (${printable(entry.result)}). Still watching, so the next try shows here`,
    );
    return undefined;
  };

  for (;;) {
    const began = world.now();
    let connected = false;
    for await (const line of world.stream(where)) {
      connected = true;
      if (dropped) say(`pane: connected again to ${from}`);
      dropped = false;
      const entry = parseEntry(line);
      if (entry === undefined) continue;
      lastContact = world.now();
      where = { after: entry.cursor };
      const outcome = show(entry);
      if (outcome !== undefined) return outcome;
    }
    if (connected && world.now() - began >= HELD_MS) lastContact = world.now();
    if (outOfPatience()) return lost();
    if (!dropped) say(`pane: lost the connection to ${from}, trying again`);
    dropped = true;
    await world.sleep(RETRY_MS);
  }
}
