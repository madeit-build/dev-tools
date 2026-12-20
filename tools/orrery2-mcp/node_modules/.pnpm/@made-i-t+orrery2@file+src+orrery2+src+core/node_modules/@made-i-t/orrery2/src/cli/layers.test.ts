// Health and notes reach the command line as files the person names.
import { describe, expect, it } from "vitest";
import { hostId, unitId, type Fact, type Predicate } from "../facts";
import type { Snapshot } from "../extract/extract";
import { parseArgs, run, type World } from "./cli";

const src = { kind: "declared", rev: "abc1234def" } as const;
const u = (name: string) => unitId("vik", `${name}.service`);
const unit = (name: string, needs: string[] = []): Fact[] => [
  { subject: u(name), predicate: "is", object: "service", source: src },
  { subject: u(name), predicate: "on", object: hostId("vik"), source: src },
  ...needs.map((need): Fact => ({
    subject: u(name),
    predicate: "requires" as Predicate,
    object: u(need),
    source: src,
  })),
];
const SNAPSHOT: Snapshot = {
  rev: "abc1234def",
  dirty: false,
  flake: "~/fleet/nix",
  at: "2026-12-20T01:00:00.000Z",
  facts: [
    { subject: hostId("vik"), predicate: "is", object: "host", source: src },
    ...unit("bus-schema"),
    ...unit("bus-drain", ["bus-schema"]),
    ...unit("fleet-subscribe", ["bus-schema"]),
    ...unit("quiet-one"),
  ],
};
const SINK =
  "bus\tbus-drain lag\tfail\nfleet\tfleet-subscribe is active\tfail\ngpu\ttemperature\twarn\n__complete__\t__complete__\tok\n";
const SEEN = new Date("2026-12-20T00:10:00.000Z");

function world(
  argv: string[],
  files: Record<string, string> = {},
  env: Record<string, string> = {},
) {
  const out: string[] = [],
    err: string[] = [];
  const appended: Record<string, string> = {};
  const written: Record<string, string> = {};
  const w: World = {
    argv,
    env,
    out: (text) => void out.push(text),
    err: (text) => void err.push(text),
    now: () => new Date("2026-12-20T01:10:00.000Z"),
    extract: async () => SNAPSHOT,
    load: async () => SNAPSHOT,
    save: async () => "/state/x.jsonl",
    write: async (path, text) => void (written[path] = text),
    read: async (path) =>
      path in files ? { text: files[path]!, modified: SEEN } : null,
    append: async (path, text) =>
      void (appended[path] = (appended[path] ?? "") + text),
    user: () => "matt",
  };
  return {
    w,
    out: () => out.join(""),
    err: () => err.join(""),
    appended,
    written,
  };
}

describe("arguments", () => {
  it("take a sink per host, more than once, and a notes file", () => {
    expect(
      parseArgs([
        "why-red",
        "vik",
        "--health",
        "vik=/s/vik.tsv",
        "--health",
        "box=/s/box.tsv",
        "--notes",
        "/n.jsonl",
      ]),
    ).toMatchObject({
      command: "why-red",
      subject: "vik",
      health: ["vik=/s/vik.tsv", "box=/s/box.tsv"],
      notes: "/n.jsonl",
    });
  });

  it("let a note be several words, and nothing else", () => {
    expect(
      parseArgs(["note", "vik/bus-drain", "lagging", "since", "noon"]),
    ).toMatchObject({
      command: "note",
      subject: "vik/bus-drain",
      text: "lagging since noon",
    });
    expect(parseArgs(["note", "vik/bus-drain"])).toBe(
      "note needs something to say",
    );
    expect(parseArgs(["stops", "a", "b"])).toBe(
      "stops takes one thing to ask about, and got 2",
    );
  });
});

describe("why-red", () => {
  it("groups a host's red checks and says how old the run is", async () => {
    const { w, out } = world(["why-red", "vik", "--health", "vik=/s/vik.tsv"], {
      "/s/vik.tsv": SINK,
    });
    expect(await run(w)).toBe(0);
    expect(out()).toBe(
      "vik: 3 checks failing or warning, in 2 groups\n"
        + "\n  bus-schema.service, which no check is about\n"
        + "    fail  bus / bus-drain lag                  about bus-drain.service\n"
        + "    fail  fleet / fleet-subscribe is active    about fleet-subscribe.service\n"
        + "\n  gpu, a doctor section; orrery matched no unit by name\n"
        + "    warn  gpu / temperature\n"
        + "\na shared dependency is where to look first, not a diagnosis; which unit a check is about is matched by name\n"
        + "a dependency that a passing check also rests on is not offered as shared\n"
        + "snapshot abc1234, 10 minutes old\n"
        + "doctor on vik, seen 60 minutes ago\n",
    );
  });

  it("reads where the sinks are from the environment, and a flag wins", async () => {
    const env = { ORRERY_HEALTH: "vik=/env/vik.tsv" };
    expect(
      (await ran(["why-red", "vik"], { "/env/vik.tsv": SINK }, env)).out,
    ).toContain("3 checks failing");
    expect(
      (
        await ran(
          ["why-red", "vik", "--health", "vik=/flag.tsv"],
          {
            "/env/vik.tsv": SINK,
            "/flag.tsv": "a\tb\tok\n__complete__\t__complete__\tok\n",
          },
          env,
        )
      ).out,
    ).toContain("nothing is failing or warning on vik");
  });

  it("says what could not be read, and still answers", async () => {
    const got = await ran(
      ["why-red", "vik", "--health", "vik=/gone.tsv", "--health", "nonsense"],
      {},
    );
    expect(got.err).toBe(
      "skipped: --health nonsense is not host=file\nskipped: health for vik: cannot read /gone.tsv\n",
    );
    expect(got.out).toContain("no doctor run for vik is loaded");
    const bad = await ran(["why-red", "vik", "--health", "vik=/s.tsv"], {
      "/s.tsv": "a\tb\n" + SINK,
    });
    expect(bad.err).toBe(
      "skipped: health for vik, line 1: not three tab separated fields\n",
    );
    expect(bad.out).toContain("3 checks failing");
  });

  it("gives the same answer as JSON, with each layer's age", async () => {
    const { w, out } = world(
      ["why-red", "vik", "--json", "--health", "vik=/s/vik.tsv"],
      { "/s/vik.tsv": SINK },
    );
    await run(w);
    const answer = JSON.parse(out());
    expect(answer.rows).toHaveLength(2);
    expect(answer.layers).toEqual([
      {
        kind: "health",
        host: "vik",
        at: "2026-12-20T00:10:00.000Z",
        complete: true,
        unread: 0,
      },
    ]);
  });
});

async function ran(
  argv: string[],
  files: Record<string, string>,
  env: Record<string, string> = {},
) {
  const made = world(argv, files, env);
  const code = await run(made.w);
  return {
    code,
    out: made.out(),
    err: made.err(),
    appended: made.appended,
    written: made.written,
  };
}

describe("dark", () => {
  it("lists what no check is about and no note mentions", async () => {
    const notes =
      JSON.stringify({
        about: u("quiet-one"),
        text: "on purpose",
        by: "matt",
        at: "2026-12-19T00:00:00Z",
      }) + "\n";
    const got = await ran(
      ["dark", "vik", "--health", "vik=/s.tsv", "--notes", "/n.jsonl"],
      { "/s.tsv": SINK, "/n.jsonl": notes },
    );
    expect(got.out).toContain(
      "1 unit on vik that no check is about and no note mentions:\n  bus-schema.service\n",
    );
  });
});

describe("note", () => {
  it("appends one line to the notes file and to nothing else", async () => {
    const got = await ran(
      [
        "note",
        "vik/bus-drain",
        "lagging",
        "since",
        "noon",
        "--notes",
        "/n.jsonl",
      ],
      {},
    );
    expect(got.code).toBe(0);
    expect(got.appended).toEqual({
      "/n.jsonl":
        JSON.stringify({
          about: u("bus-drain"),
          text: "lagging since noon",
          by: "matt",
          at: "2026-12-20T01:10:00.000Z",
        }) + "\n",
    });
    expect(got.written).toEqual({});
    expect(got.out).toBe("noted on bus-drain.service on vik, in /n.jsonl\n");
  });

  it("refuses without a notes file, or about something the snapshot does not have", async () => {
    const none = await ran(["note", "vik/bus-drain", "x"], {});
    expect([none.code, none.err, none.appended]).toEqual([
      2,
      "note needs --notes <file> or ORRERY_NOTES; orrery has no default place to write\n",
      {},
    ]);
    const gone = await ran(
      ["note", "vik/nope", "x", "--notes", "/n.jsonl"],
      {},
    );
    expect([gone.code, gone.appended]).toEqual([2, {}]);
  });
});

describe("show", () => {
  it("includes what a doctor saw and what a person wrote, with who said it", async () => {
    const notes =
      JSON.stringify({
        about: u("bus-drain"),
        text: "lagging",
        by: "matt",
        at: "2026-12-19T00:00:00Z",
      }) + "\n";
    const got = await ran(
      [
        "show",
        "vik/bus-drain",
        "--health",
        "vik=/s.tsv",
        "--notes",
        "/n.jsonl",
      ],
      { "/s.tsv": SINK, "/n.jsonl": notes },
    );
    expect(got.out).toMatch(/note\s+lagging\s+\(noted\)/);
    expect(got.out).toMatch(/<- checks\s+bus\/bus-drain lag\s+\(inferred\)/);
  });
});

describe("export", () => {
  it("puts the layers in the file, with their ages", async () => {
    const got = await ran(
      ["export", ".", "--out", "/site", "--health", "vik=/s.tsv"],
      { "/s.tsv": SINK },
    );
    const file = JSON.parse(got.written["/site/snapshot.json"]!);
    expect(file.layers).toEqual([
      {
        kind: "health",
        host: "vik",
        at: "2026-12-20T00:10:00.000Z",
        complete: true,
        unread: 0,
      },
    ]);
    expect(
      file.facts.filter((fact: Fact) => fact.predicate === "health"),
    ).toHaveLength(3);
    expect(
      file.facts.filter((fact: Fact) => fact.predicate === "checks"),
    ).toHaveLength(2);
  });
});
