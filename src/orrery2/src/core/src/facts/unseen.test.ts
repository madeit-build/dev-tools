// A character nobody can see must not hide a secret from the redactor, or
// ride into an answer an agent reads.
import { describe, expect, it } from "vitest";
import { cleanFlakeRef, cleanId, cleanText, sanitizeFact } from "./sanitize";

const ZW = "\u200b";
const split = (text: string, at: number): string =>
  `${text.slice(0, at)}${ZW}${text.slice(at)}`;

describe("unseen characters and the redactor", () => {
  it.each([
    "TOKEN=hunter2",
    "run with API_KEY=abc123 set",
    "/run/secrets/app_key",
    "/nix/store/0123456789abcdfghijklmnpqrsvwxyz-app/bin/app",
    "/Users/someone/code/fleet",
  ])(
    "cleans %s the same with a zero width inside it, wherever it sits",
    (text) => {
      const plain = cleanText(text);
      for (let at = 1; at < text.length; at += 1)
        expect(cleanText(split(text, at))).toBe(plain);
    },
  );

  it("never lets a secret's value through behind a split name", () => {
    expect(cleanText(`TO${ZW}KEN=hunter2`)).not.toContain("hunter2");
    expect(cleanText(`PASS\u2060WORD=hunter2`)).not.toContain("hunter2");
  });

  it("cleans an id and a flake reference the same way", () => {
    const store = "/nix/store/0123456789abcdfghijklmnpqrsvwxyz-src/nix/a.nix";
    expect(cleanId(`module:${split(store, 14)}`)).toBe(
      cleanId(`module:${store}`),
    );
    expect(cleanFlakeRef(split("/Users/someone/code/fleet", 9))).toBe(
      cleanFlakeRef("/Users/someone/code/fleet"),
    );
  });

  it("cleans inferred evidence the same way", () => {
    const fact = (evidence: string) =>
      sanitizeFact({
        subject: "unit:vik/a.service",
        predicate: "checks",
        object: "unit:vik/b.service",
        source: { kind: "inferred", rev: "r", rule: "x", evidence },
      }).source;
    expect(fact(`TO${ZW}KEN=hunter2`)).toEqual(fact("TOKEN=hunter2"));
  });
});

describe("what counts as unseen", () => {
  it.each([
    ["a variation selector", "\ufe0f"],
    ["a supplementary variation selector", String.fromCodePoint(0xe0100)],
    ["a Hangul filler", "\u3164"],
    ["a tag character", String.fromCodePoint(0xe0041)],
    ["a direction override", "\u202e"],
    ["a soft hyphen", "\u00ad"],
    ["a line separator", "\u2028"],
  ])("includes %s", (_name, character) => {
    expect(cleanText(`ok${character}ay`)).toBe("okay");
  });
});
