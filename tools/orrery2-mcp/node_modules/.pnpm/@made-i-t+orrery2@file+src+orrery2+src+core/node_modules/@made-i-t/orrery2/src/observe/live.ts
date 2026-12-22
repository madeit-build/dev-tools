import { clean, runFacts, type Row, type Sink } from "./doctor";

// How far back a run still counts. A host that stopped sending has no
// health worth quoting, and saying so is the answer.
export const LIVE_WINDOW = "15m";
export const LIVE_WINDOW_WORDS = "15 minutes";

// Samples and not only the latest value: the time a run was recorded comes
// with it, so a check and its age can never be from two different answers.
const QUERY = `net_check{host!=""}[${LIVE_WINDOW}]`;

const STATUS_OF: Record<string, string> = {
  "1": "ok",
  "0.5": "warn",
  "0": "fail",
};

// A doctor cut short sends this failing row in place of the ones it never
// reached, where a sink file is missing its last line.
const CUT_SHORT = { section: "doctor", label: "the health run completed" };

export function liveQuery(address: string): string {
  let url: URL | null = null;
  try {
    url = new URL(address);
  } catch {
    // Said below: the address itself may hold a credential.
  }
  if (
    url === null
    || !["http:", "https:"].includes(url.protocol)
    || url.username !== ""
    || url.password !== ""
    || url.search !== ""
  )
    throw new Error(
      "the address in --health-url or ORRERY_HEALTH_URL cannot be used. Give an http or https address with no user, password or query in it",
    );
  const base = url.origin + url.pathname.replace(/\/+$/, "");
  return `${base}/api/v1/query?${new URLSearchParams({ query: QUERY }).toString()}`;
}

interface Series {
  metric: Record<string, unknown>;
  values: [number, string][];
}

function isSeries(value: unknown): value is Series {
  const series = value as Series | null;
  return (
    typeof series?.metric === "object"
    && series.metric !== null
    && Array.isArray(series.values)
    && series.values.length > 0
    && series.values.every(
      (sample) => Array.isArray(sample) && Number.isFinite(sample[0]),
    )
  );
}

interface Answer {
  status?: unknown;
  data?: Record<string, unknown>;
}

function parsed(text: string): Answer | null {
  try {
    return JSON.parse(text) as Answer | null;
  } catch {
    return null;
  }
}

function seriesOf(text: string): Series[] {
  const body = parsed(text);
  const { resultType, result } = body?.data ?? {};
  if (
    body?.status !== "success"
    || resultType !== "matrix"
    || !Array.isArray(result)
    || !result.every(isSeries)
  )
    throw new Error("what came back is not a Prometheus answer");
  return result;
}

const word = (value: unknown): string =>
  typeof value === "string" ? clean(value) : "";

export type LiveRun = Sink & { at: string };

// Each host's newest run. One run sends all its rows at one moment, so a
// check whose last sample is older is one the newest run no longer has.
export function readLive(text: string): { runs: Map<string, LiveRun> } {
  const byHost = new Map<string, Series[]>();
  for (const series of seriesOf(text)) {
    const host = word(series.metric.host);
    if (host !== "") byHost.set(host, [...(byHost.get(host) ?? []), series]);
  }

  const runs = new Map<string, LiveRun>();
  for (const [host, all] of byHost) {
    const last = (series: Series): [number, string] => series.values.at(-1)!;
    const newest = Math.max(...all.map((series) => last(series)[0]));
    const rows = all
      .filter((series) => last(series)[0] === newest)
      .map((series, index): Row => {
        const where = `row ${index + 1}`;
        const section = word(series.metric.section);
        const label = word(series.metric.name);
        const status = STATUS_OF[last(series)[1]] ?? "";
        return section === "" || label === ""
          ? { where, refused: "no section or no name" }
          : { where, section, label, status };
      });
    const whole = rows.filter(
      (row) => "refused" in row
               || row.section !== CUT_SHORT.section
               || row.label !== CUT_SHORT.label,
    );
    const at = new Date(newest * 1000).toISOString();
    runs.set(host, {
      ...runFacts(whole, whole.length === rows.length, host, at),
      at,
    });
  }
  return { runs };
}
