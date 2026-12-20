// A character nobody can see must not hide a secret from the redactor, or
// ride into an answer an agent reads.
import { describe, expect, it } from "vitest";
import { cleanFlakeRef, cleanId, cleanText, sanitizeFact } from "./sanitize";

const ZW = "\u200b";
const split = (text: string, at: number): string =>
  `${text.slice(0, at)}${ZW}${text.slice(at)}`;

describe("unseen characters and the redactor", () => {
  it.each([
    "/nix/store/0123456789abcdfghijklmnpqrsvwxyz-app/bin/app",
    "/Users/someone/code/fleet",
  ])(
    "scrubs %s the same with a zero width inside it, wherever it sits",
    (text) => {
      const plain = cleanText(text);
      for (let at = 1; at < text.length; at += 1)
        expect(cleanText(split(text, at))).toBe(plain);
    },
  );

  it.each([
    ["TOKEN=hunter2", "hunter2"],
    ["run with API_KEY=abc123 set", "abc123"],
    ["/run/secrets/app_key", "app_key"],
    ["tool --token hunter2", "hunter2"],
  ])(
    "redacts all of %s when a zero width sits anywhere in it",
    (text, secret) => {
      for (let at = 1; at < text.length; at += 1) {
        const cleaned = cleanText(split(text, at));
        expect(cleaned).not.toContain(secret);
        expect(cleaned.replace(/\s/g, "")).not.toContain(secret);
      }
    },
  );

  it.each(["\u2028", "\u2029", "\ufeff", "\u200b", "\u00ad"])(
    "redacts a flag's value when %j stands where the space was",
    (between) => {
      expect(cleanText(`tool --token${between}hunter2`)).not.toContain(
        "hunter2",
      );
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

describe("two unseen characters at once", () => {
  it.each([
    "tool --to\u200bken\u2028hunter2",
    "tool --to\u2028ken\u200bhunter2",
    "PASS\u200bWORD\ufeff=\u200bhunter2",
    "tool --db\u200b_pw\u2028hunter2",
    "tool --db_\u200bpw\u200bhunter2",
    "redis://us\u200ber:hun\u2060ter2@host",
    "Authori\u200bzation:\u2028Bearer hunter2",
  ])("keeps nothing of %j", (text) => {
    expect(cleanText(text)).toBe("<redacted>");
  });

  it("still keeps ordinary words that carry an emoji", () => {
    expect(cleanText("the web site \u2764\ufe0f")).toBe("the web site \u2764");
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
