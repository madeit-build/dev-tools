import { describe, expect, it } from "vitest";
import { unitId, type Fact, type Predicate } from "@orrery/facts";
import { view } from "@orrery/query";
import { ask } from "./ask";

const src = { kind: "declared", rev: "r" } as const;
const u = (name: string, host = "vik") => unitId(host, name);
const rel = (from: string, predicate: Predicate, to: string): Fact => ({
  subject: from,
  predicate,
  object: to,
  source: src,
});
const is = (id: string): Fact => ({
  subject: id,
  predicate: "is",
  object: "service",
  source: src,
});
const v = view([
  is(u("a.service")),
  is(u("b.service")),
  is(u("b.service", "box")),
  rel(u("a.service"), "requires", u("b.service")),
]);

describe("the ask box", () => {
  it("runs the same queries the command line runs", () => {
    const asked = ask(v, "stops vik/b");
    expect(asked).toMatchObject({
      ok: true,
      query: "stops",
      subject: u("b.service"),
    });
    expect(asked.ok && asked.answer.rows).toEqual([
      { unit: u("a.service"), via: "requires", through: u("b.service") },
    ]);
  });

  it("takes a bare name as a question about that thing", () => {
    expect(ask(v, "  a ")).toMatchObject({
      ok: true,
      query: "show",
      subject: u("a.service"),
    });
  });

  it("says which when a name is on several hosts", () => {
    expect(ask(v, "stops b")).toEqual({
      ok: false,
      message:
        "b names 2 things: box/b.service, vik/b.service. Say which, as host/name.",
    });
  });

  it("says so when it knows nothing by that name, or is asked nothing", () => {
    expect(ask(v, "stops nope")).toEqual({
      ok: false,
      message: "nothing named nope in this snapshot",
    });
    expect(ask(v, "   ")).toEqual({
      ok: false,
      message: "ask: stops, needs, where or show, then a unit as host/name",
    });
  });
});
