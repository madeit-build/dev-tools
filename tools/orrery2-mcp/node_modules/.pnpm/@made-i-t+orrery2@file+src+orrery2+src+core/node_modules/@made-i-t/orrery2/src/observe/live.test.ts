import { describe, expect, it } from "vitest";
import { readSink } from "./doctor";
import { liveQuery, readLive } from "./live";

const T = 1_797_909_245.863;
const row = (
  host: string,
  section: string,
  name: string,
  ...values: [number, string][]
) => ({ metric: { __name__: "net_check", host, section, name }, values });
const body = (...result: unknown[]) =>
  JSON.stringify({ status: "success", data: { resultType: "matrix", result } });

describe("the question", () => {
  it("is one instant query on the address given, whatever path it sits under", () => {
    const asked = new URL(liveQuery("https://prom.example.test/base/"));
    expect(asked.origin + asked.pathname).toBe(
      "https://prom.example.test/base/api/v1/query",
    );
    expect([...asked.searchParams]).toEqual([
      ["query", 'net_check{host!=""}[15m]'],
    ]);
  });

  it("refuses an address that is not http, or that carries a credential, without repeating it", () => {
    for (const address of [
      "ftp://prom.example.test",
      "prom.example.test",
      "https://me:tok3n@prom.example.test",
      "https://prom.example.test/?key=tok3n",
    ]) {
      expect(() => liveQuery(address)).toThrow(
        /an http or https address with no user, password or query in it/,
      );
      expect(() => liveQuery(address)).not.toThrow(/tok3n/);
    }
  });
});

describe("the answer", () => {
  it("is the same facts a sink file of that run gives", () => {
    const at = new Date(T * 1000).toISOString();
    const { runs } = readLive(
      body(
        row("vik", "bus", "bus-drain lag", [T, "0"]),
        row("vik", "caddy", "caddy is active", [T, "1"]),
        row("vik", "gpu", "temperature", [T, "0.5"]),
      ),
    );
    const sink =
      "bus\tbus-drain lag\tfail\ncaddy\tcaddy is active\tok\ngpu\ttemperature\twarn\n__complete__\t__complete__\tok\n";
    expect(runs.get("vik")).toEqual({ ...readSink(sink, "vik", at), at });
  });

  it("keeps each host's newest run, and drops a check that run no longer has", () => {
    const { runs } = readLive(
      body(
        row("vik", "bus", "lag", [T - 120, "0"], [T, "1"]),
        row("vik", "old", "retired check", [T - 120, "0"]),
        row("box", "gpu", "temperature", [T - 60, "1"]),
      ),
    );
    const health = (host: string) =>
      runs.get(host)!
          .facts.filter((fact) => fact.predicate === "health")
          .map((fact) => [fact.subject, fact.object]);
    expect(health("vik")).toEqual([["check:vik/bus/lag", "ok"]]);
    expect(health("box")).toEqual([["check:box/gpu/temperature", "ok"]]);
    expect(runs.get("box")!.at).toBe(new Date((T - 60) * 1000).toISOString());
  });

  it("knows a run that did not finish by the row the exporter adds, and never as a check", () => {
    const { runs } = readLive(
      body(
        row("vik", "bus", "lag", [T, "1"]),
        row("vik", "doctor", "the health run completed", [T, "0"]),
      ),
    );
    const run = runs.get("vik")!;
    expect(run.complete).toBe(false);
    expect(
      run.facts.filter((fact) => fact.predicate === "health"),
    ).toHaveLength(1);
    expect(run.facts.map((fact) => fact.object)).toContain(
      "doctor: the run did not finish",
    );
  });

  it("counts a row it cannot read and never guesses it is fine", () => {
    const { runs } = readLive(
      body(
        row("vik", "bus", "lag", [T, "1"]),
        row("vik", "bus", "odd", [T, "0.7"]),
        { metric: { host: "vik", section: "bus" }, values: [[T, "1"]] },
        { metric: { section: "bus", name: "hostless" }, values: [[T, "1"]] },
      ),
    );
    const run = runs.get("vik")!;
    expect(run.unread).toBe(2);
    expect(
      run.facts.filter((fact) => fact.predicate === "health"),
    ).toHaveLength(1);
    expect([...runs.keys()]).toEqual(["vik"]);
  });

  it("strips characters nobody can see from a check's name", () => {
    const { runs } = readLive(
      body(row("vik", "bus", "la\u202eg\u001b[31m", [T, "1"])),
    );
    expect(JSON.stringify(runs.get("vik")!.facts)).not.toMatch(
      /\u202e|\\u001b/,
    );
  });

  it("refuses what is not a Prometheus answer", () => {
    for (const text of [
      "<html>sign in</html>",
      "null",
      "{}",
      '{"status":"success","data":{"resultType":"vector","result":[]}}',
      '{"status":"error","error":"boom"}',
    ])
      expect(() => readLive(text)).toThrow(/not a Prometheus answer/);
    expect(readLive(body()).runs.size).toBe(0);
  });
});
