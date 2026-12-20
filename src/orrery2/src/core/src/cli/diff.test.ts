// `orrery2 diff <rev>`: what switching from that revision to this one does.
import { describe, expect, it } from "vitest";
import {
  hostId,
  unitId,
  type Fact,
  type Predicate,
  type Value,
} from "../facts";
import type { Snapshot } from "../extract/extract";
import { parseArgs, run, type World } from "./cli";

const u = (name: string) => unitId("vik", `${name}.service`);
function snap(
  rev: string,
  schemaPrint: string,
  caretaker: Predicate,
): Snapshot {
  const src = { kind: "declared", rev } as const;
  const say = (subject: string, predicate: Predicate, object: Value): Fact => ({
    subject,
    predicate,
    object,
    source: src,
  });
  const unit = (name: string, print: string) => [
    say(u(name), "is", "service"),
    say(u(name), "on", hostId("vik")),
    say(u(name), "fingerprint", print),
  ];
  return {
    rev,
    dirty: false,
    flake: "x",
    at: "2026-12-20T01:00:00.000Z",
    facts: [
      say(hostId("vik"), "is", "host"),
      ...unit("schema", schemaPrint),
      ...unit("caretaker", "c"),
      ...unit("drain", "d"),
      say(u("caretaker"), caretaker, u("schema")),
      say(u("drain"), "requires", u("schema")),
      say(unitId("vik", "multi-user.target"), "is", "target"),
      say(unitId("vik", "multi-user.target"), "on", hostId("vik")),
      say(unitId("vik", "multi-user.target"), "wants", u("drain")),
    ],
  };
}
const OLD = snap("aaaaaaa1111", "1", "requires");
const NEW = snap("bbbbbbb2222", "2", "requires");
async function ran(
  argv: string[],
  held: Record<string, Snapshot> = { aaaaaaa: OLD, "": NEW },
) {
  const out: string[] = [],
    err: string[] = [];
  const asked: (string | undefined)[] = [];
  const written: Record<string, string> = {};
  const w: World = {
    argv,
    env: {},
    out: (t) => void out.push(t),
    err: (t) => void err.push(t),
    now: () => new Date("2026-12-20T01:10:00.000Z"),
    extract: async () => NEW,
    save: async () => "/s",
    write: async (path, text) => {
      written[path] = text;
    },
    user: () => "matt",
    load: async (_flake, rev) => {
      asked.push(rev);
      return held[rev ?? ""] ?? null;
    },
    read: async () => null,
    append: async () => {},
  };
  const code = await run(w);
  return { code, out: out.join(""), err: err.join(""), asked, written };
}

describe("arguments", () => {
  it("take the revision to compare from, and a host", () => {
    expect(
      parseArgs(["diff", "aaaaaaa", "--host", "vik", "--rev", "bbbbbbb"]),
    ).toMatchObject({
      command: "diff",
      subject: "aaaaaaa",
      host: "vik",
      rev: "bbbbbbb",
    });
    expect(parseArgs(["diff"])).toBe("diff needs the revision to compare from");
  });
});

describe("diff", () => {
  it("says what each unit does, and what goes down with it", async () => {
    const got = await ran(["diff", "aaaaaaa"]);
    expect(got.code).toBe(0);
    expect(got.out).toBe(
      "switching from aaaaaaa to bbbbbbb\n\n"
        + "vik: 1 unit changes, 2 more go with it\n"
        + "  schema.service     stops, then starts\n"
        + "  caretaker.service  stops with it (requires schema.service), and nothing starts it again\n"
        + "  drain.service      stops with it (requires schema.service); something still wants it, so it starts again\n"
        + "\nthis is what is declared, not what is running: a job that is not running at the switch is not interrupted\n"
        + "snapshots: aaaaaaa taken 10 minutes ago, bbbbbbb taken 10 minutes ago\n",
    );
    expect(got.asked).toEqual([undefined, "aaaaaaa"]);
  });

  it("compares to the snapshot --rev names", async () => {
    const got = await ran(["diff", "aaaaaaa", "--rev", "ccccccc"], {
      aaaaaaa: OLD,
      ccccccc: snap("ccccccc3333", "1", "requires"),
    });
    expect(got.out).toContain(
      "nothing declared on vik differs between these revisions\n",
    );
    expect(got.out).toContain("switching from aaaaaaa to ccccccc\n");
  });

  it("gives the same answer as JSON", async () => {
    const json = JSON.parse((await ran(["diff", "aaaaaaa", "--json"])).out);
    expect(json).toMatchObject({
      query: "diff",
      from: { rev: "aaaaaaa1111" },
      snapshot: { rev: "bbbbbbb2222" },
    });
    expect(json.rows).toHaveLength(3);
  });

  it("says how to take the snapshot it does not have", async () => {
    const got = await ran(["diff", "fffffff"]);
    expect([got.code, got.out]).toEqual([1, ""]);
    expect(got.err).toContain("no snapshot of . at fffffff");
  });

  it("says when both names are the same snapshot", async () => {
    const got = await ran(["diff", "bbbbbbb"], { bbbbbbb: NEW, "": NEW });
    expect(got.out).toContain(
      "bbbbbbb is the snapshot being compared to, so there is nothing to compare. Name the revision to switch to with --rev.\n",
    );
  });
});

describe("export --against", () => {
  it("puts the comparison in the file for the map's deploy lens", async () => {
    const got = await ran([
      "export",
      ".",
      "--out",
      "/site",
      "--against",
      "aaaaaaa",
    ]);
    expect(got.code).toBe(0);
    const file = JSON.parse(got.written["/site/snapshot.json"]!);
    expect(file.comparison.from).toEqual({
      rev: "aaaaaaa1111",
      dirty: false,
      at: "2026-12-20T01:00:00.000Z",
    });
    expect(file.comparison.rows).toHaveLength(3);
    expect(file.comparison.notes).toHaveLength(1);
    expect(file.comparison.compared).toEqual(["vik"]);
    expect(got.out).toContain("compared against aaaaaaa: 3 units affected");
  });

  it("writes nothing when the snapshot to compare against is not there", async () => {
    const got = await ran([
      "export",
      ".",
      "--out",
      "/site",
      "--against",
      "fffffff",
    ]);
    expect([got.code, got.written]).toEqual([1, {}]);
    expect(got.err).toContain("no snapshot of . at fffffff");
  });

  it("leaves the comparison out when none is asked for", async () => {
    const got = await ran(["export", ".", "--out", "/site"]);
    expect(
      "comparison" in JSON.parse(got.written["/site/snapshot.json"]!),
    ).toBe(false);
  });
});

describe("diff, on a unit that is new", () => {
  it("says whether anything starts it", async () => {
    const withNew = snap("ddddddd4444", "1", "requires");
    const src = { kind: "declared", rev: "ddddddd4444" } as const;
    for (const name of ["wanted", "loose"]) {
      withNew.facts.push(
        { subject: u(name), predicate: "is", object: "service", source: src },
        {
          subject: u(name),
          predicate: "on",
          object: hostId("vik"),
          source: src,
        },
      );
    }
    withNew.facts.push({
      subject: unitId("vik", "multi-user.target"),
      predicate: "wants",
      object: u("wanted"),
      source: src,
    });
    const got = await ran(["diff", "aaaaaaa", "--rev", "ddddddd"], {
      aaaaaaa: OLD,
      ddddddd: withNew,
    });
    expect(got.out).toContain(
      "  loose.service   is new; nothing starts it at the switch\n",
    );
    expect(got.out).toContain(
      "  wanted.service  is new; something wants it, so it starts\n",
    );
  });
});
