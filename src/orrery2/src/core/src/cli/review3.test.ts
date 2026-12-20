// Findings from a fresh review of milestone 3, at the command line.
import { describe, expect, it } from "vitest";
import { hostId, unitId, type Fact } from "../facts";
import type { Snapshot } from "../extract/extract";
import { run, type World } from "./cli";

const src = { kind: "declared", rev: "abc1234def" } as const;
const caddy = unitId("vik", "caddy.service");
const SNAPSHOT: Snapshot = {
  rev: "abc1234def",
  dirty: false,
  flake: "x",
  at: "2026-12-20T01:00:00.000Z",
  facts: [
    { subject: hostId("vik"), predicate: "is", object: "host", source: src },
    { subject: caddy, predicate: "is", object: "service", source: src },
    { subject: caddy, predicate: "on", object: hostId("vik"), source: src },
  ] as Fact[],
};
async function ran(argv: string[], files: Record<string, string>) {
  const out: string[] = [],
    err: string[] = [];
  const appended: Record<string, string> = {};
  let extracted = 0;
  const w: World = {
    argv,
    env: {},
    out: (t) => void out.push(t),
    err: (t) => void err.push(t),
    now: () => new Date("2026-12-20T01:10:00.000Z"),
    extract: async () => {
      extracted += 1;
      return SNAPSHOT;
    },
    load: async () => SNAPSHOT,
    save: async () => "/s",
    write: async () => {},
    user: () => "matt",
    read: async (path) =>
      path in files
        ? { text: files[path]!, modified: new Date("2026-12-20T00:10:00.000Z") }
        : null,
    append: async (path, text) =>
      void (appended[path] = (appended[path] ?? "") + text),
  };
  const code = await run(w);
  return { code, out: out.join(""), err: err.join(""), appended, extracted };
}
const SINK =
  "web\tcaddy is active\tFAIL\nweb\tcaddy cert\tok\n__complete__\t__complete__\tok\n";

describe("unread sink rows", () => {
  it("are in the footer and in the JSON", async () => {
    expect(
      (
        await ran(["why-red", "vik", "--health", "vik=/s.tsv"], {
          "/s.tsv": SINK,
        })
      ).out,
    ).toContain(
      "doctor on vik, seen 60 minutes ago, with 1 row it could not read\n",
    );
    const json = JSON.parse(
      (
        await ran(["why-red", "vik", "--json", "--health", "vik=/s.tsv"], {
          "/s.tsv": SINK,
        })
      ).out,
    );
    expect(json.layers).toEqual([
      {
        kind: "health",
        host: "vik",
        at: "2026-12-20T00:10:00.000Z",
        complete: true,
        unread: 1,
      },
    ]);
    expect(json.notes).toContain("incomplete: doctor: 1 row could not be read");
  });
});

describe("note", () => {
  const held = JSON.stringify({
    about: caddy,
    text: "first",
    by: "matt",
    at: "2026-12-19T00:00:00.000Z",
  });

  it("starts a new line when the file was left without one", async () => {
    const got = await ran(
      ["note", "vik/caddy", "second", "--notes", "/n.jsonl"],
      { "/n.jsonl": held },
    );
    expect(got.appended["/n.jsonl"]?.startsWith("\n{")).toBe(true);
    expect(
      (
        await ran(["note", "vik/caddy", "second", "--notes", "/n.jsonl"], {
          "/n.jsonl": held + "\n",
        })
      ).appended["/n.jsonl"]?.startsWith("{"),
    ).toBe(true);
    expect(
      (
        await ran(["note", "vik/caddy", "second", "--notes", "/new.jsonl"], {})
      ).appended["/new.jsonl"]?.startsWith("{"),
    ).toBe(true);
  });

  it("refuses for want of a notes file before it evaluates anything", async () => {
    const got = await ran(["note", "vik/caddy", "x", "--fresh"], {});
    expect([got.code, got.extracted]).toEqual([2, 0]);
  });
});

describe("what a person typed, echoed back", () => {
  it("cannot move the cursor", async () => {
    const got = await ran(
      [
        "why-red",
        "vik",
        "--health",
        "\u001b[2Jbad",
        "--health",
        "vik=/gone\u001b[2J.tsv",
      ],
      {},
    );
    expect(got.err).not.toContain("\u001b");
    expect(got.err).toContain("is not host=file");
  });
});
