// doctor's last question: can each observer's source be read, and how old is it.
import { describe, expect, it } from "vitest";
import { observerLines } from "./layers";

const NOW = new Date("2026-12-20T03:00:00.000Z");
const reader = (
  files: Record<string, string>,
  env: Record<string, string>,
) => ({
  env,
  err: () => {},
  get: async () => "",
  read: async (path: string) =>
    path in files
      ? { text: files[path]!, modified: new Date("2026-12-20T01:00:00.000Z") }
      : null,
});
const none = { health: [], healthUrl: undefined, notes: undefined };

describe("doctor, on observers", () => {
  it("says each sink's age, whether its run finished, and what to do about one it cannot read", async () => {
    const env = {
      ORRERY_HEALTH: "vik=/s/vik.tsv,box=/s/box.tsv,cerberus=/s/c.tsv",
      ORRERY_NOTES: "/n.jsonl",
    };
    const files = {
      "/s/vik.tsv": "a\tb\tok\n__complete__\t__complete__\tok\n",
      "/s/c.tsv": "a\tb\tok\n",
      "/n.jsonl": "{bad\n",
    };
    expect(await observerLines(reader(files, env), none, NOW)).toEqual([
      "ok    health for vik: 1 checks, seen 2 hours ago",
      "fail  health for box: cannot read /s/box.tsv. Point it at a file 'box-doctor --sink <file>' wrote",
      "warn  health for cerberus: 1 checks, seen 2 hours ago, in a run that did not finish",
      "warn  notes: 0 notes, 1 lines that are not notes, in /n.jsonl",
    ]);
  });

  it("says plainly when nothing is configured, which is fine", async () => {
    expect(await observerLines(reader({}, {}), none, NOW)).toEqual([
      "ok    health: none configured (--health host=file, ORRERY_HEALTH or ORRERY_HEALTH_URL)",
      "ok    notes: no file configured (--notes or ORRERY_NOTES)",
    ]);
    expect(
      await observerLines(
        reader({}, { ORRERY_NOTES: "/new.jsonl" }),
        none,
        NOW,
      ),
    ).toContain(
      "ok    notes: /new.jsonl does not exist yet; 'orrery2 note' will create it",
    );
  });
});
