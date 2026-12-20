// From the review of the MCP server and the darwin fixes.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run, type World } from "./cli/cli";
import type { Snapshot } from "./extract/extract";
import {
  cleanText,
  hostId,
  unitId,
  type Fact,
  type Predicate,
  type Value,
} from "./facts";
import { mapOf, view, type Shown } from "./query";
import { AmbiguousRevision, loadSnapshot, saveSnapshot } from "./store/store";

describe("text nobody can see", () => {
  it("is taken out: tag characters, direction overrides, zero widths, line separators", () => {
    const hidden = `ok${String.fromCodePoint(0xe0049, 0xe0020)}\u202e\u200b\u2028\u2029\ufeff done`;
    expect(cleanText(hidden)).toBe("ok done");
  });

  it("leaves ordinary text from any script alone", () => {
    expect(cleanText("caf\u00e9 \u65e5\u672c\u8a9e ok")).toBe(
      "caf\u00e9 \u65e5\u672c\u8a9e ok",
    );
  });
});

const snap = (rev: string): Snapshot => ({
  rev,
  dirty: false,
  flake: "x",
  at: "2026-12-20T01:00:00.000Z",
  facts: [],
});

describe("a short revision two snapshots share", () => {
  it("is an error that names them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "orrery2-ambiguous-"));
    await saveSnapshot(dir, snap("abcd111"));
    await saveSnapshot(dir, snap("abcd222"));
    const error = await loadSnapshot(dir, "abcd").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AmbiguousRevision);
    expect((error as AmbiguousRevision).candidates).toEqual([
      "abcd111",
      "abcd222",
    ]);
  });

  it("is said by the command line with the candidates, as a usage error", async () => {
    let said = "";
    const world = {
      argv: ["show", "vik", "--rev", "abcd"],
      out: () => {},
      err: (text: string) => {
        said += text;
      },
      now: () => new Date(),
      load: async () => {
        throw new AmbiguousRevision("abcd", ["abcd111", "abcd222"]);
      },
      env: {},
      read: async () => null,
    } as unknown as World;
    expect(await run(world)).toBe(2);
    expect(said).toBe(
      "abcd begins 2 snapshots: abcd111, abcd222. Give more of it.\n",
    );
  });
});

const source = { kind: "declared", rev: "r1" } as const;
const say = (subject: string, predicate: Predicate, object: Value): Fact => ({
  subject,
  predicate,
  object,
  source,
});
const u = (name: string, host = "vik") => unitId(host, name);
const unit = (name: string, lifecycle: string): Fact[] => [
  say(u(name), "is", "service"),
  say(u(name), "on", hostId("vik")),
  say(u(name), "lifecycle", lifecycle),
];
const BASE = [
  say(hostId("vik"), "is", "host"),
  ...unit("a.service", "running"),
  ...unit("b.service", "running"),
  ...unit("c.service", "running"),
  ...unit("job.service", "oneshot"),
];
const OFF: Shown = {
  jobs: false,
  targets: false,
  ordering: false,
  quiet: false,
};
const drawn = (extra: Fact): string[] =>
  mapOf(view([...BASE, extra]), { kind: "host", host: "vik" }, "runtime", OFF)
    .nodes.map((node) => node.label)
    .filter((label) => ["a.service", "b.service", "c.service"].includes(label))
    .sort();
const ALL = ["a.service", "b.service", "c.service"];

describe("running units that stand alone among themselves", () => {
  it("are drawn when the only tie is to a job", () => {
    expect(drawn(say(u("job.service"), "requires", u("a.service")))).toEqual(
      ALL,
    );
  });

  it("are drawn when the only tie is to a target the flake does not define", () => {
    expect(drawn(say(u("a.service"), "wants", u("network.target")))).toEqual(
      ALL,
    );
  });

  it("are drawn when the only tie is to a unit on another host", () => {
    expect(
      drawn(say(u("a.service"), "requires", u("db.service", "box"))),
    ).toEqual(ALL);
  });
});
