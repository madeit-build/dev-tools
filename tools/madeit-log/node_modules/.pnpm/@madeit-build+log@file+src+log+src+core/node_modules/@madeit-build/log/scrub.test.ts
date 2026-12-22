import { describe, expect, it } from "vitest";
import fs from "node:fs";
import {
  DEFAULT_RULES,
  REDACTED,
  scrub,
  scrubbed,
  type ScrubRule,
} from "./scrub.ts";

interface ScrubCase {
  readonly label: string;
  readonly expect: "redact" | "keep";
  // Joined with nothing between them. A vendor-shaped fake is stored in pieces
  // so a secret scanner reading this repo does not take the fixture for a live token.
  readonly parts: readonly string[];
  readonly rule?: string;
  readonly gone?: string;
  readonly out?: string;
}

// The contract. A port to another language is done when it passes these.
const cases: ScrubCase[] = JSON.parse(
  fs.readFileSync(
    new URL("../../schema/scrub-cases.json", import.meta.url),
    "utf8",
  ),
);
const textOf = (testCase: ScrubCase): string => testCase.parts.join("");
const redactCases = cases.filter((testCase) => testCase.expect === "redact");
const keepCases = cases.filter((testCase) => testCase.expect === "keep");

describe("the shared cases", () => {
  it("hold both kinds", () => {
    expect(redactCases.length).toBeGreaterThan(20);
    expect(keepCases.length).toBeGreaterThan(10);
  });

  // The needle is the secret VALUE, not the label: a scrub that redacts only the
  // keyword and leaks the credential must fail here.
  for (const testCase of redactCases) {
    it(`redacts: ${testCase.label}`, () => {
      const result = scrubbed(textOf(testCase));
      expect(result.text).not.toContain(testCase.gone);
      expect(result.text).toContain(REDACTED);
      expect(result.hits[testCase.rule ?? ""]).toBeGreaterThanOrEqual(1);
      if (testCase.out !== undefined) expect(result.text).toBe(testCase.out);
    });
  }

  for (const testCase of keepCases) {
    it(`keeps: ${testCase.label}`, () => {
      const text = textOf(testCase);
      expect(scrubbed(text)).toEqual({ text, hits: {} });
    });
  }

  it("names a default rule in every redact case, and every default rule has a case", () => {
    const named = new Set(redactCases.map((testCase) => testCase.rule));
    expect([...named].sort()).toEqual(
      DEFAULT_RULES.map((rule) => rule.name).sort(),
    );
  });

  it("gives the same text when run over its own output", () => {
    for (const testCase of cases) {
      const once = scrub(textOf(testCase));
      expect(scrub(once)).toBe(once);
    }
  });
});

describe("scrub", () => {
  it("returns what scrubbed returns as text", () => {
    const text =
      "PASSWORD=hunter2 and sha 0123456789abcdef0123456789abcdef01234567";
    expect(scrub(text)).toBe(scrubbed(text).text);
    expect(scrub(text)).toBe(`PASSWORD=${REDACTED} and sha ${REDACTED}`);
  });

  it("uses one marker for everything it removes", () => {
    expect(REDACTED).toBe("[redacted]");
  });

  it("leaves the empty string alone", () => {
    expect(scrubbed("")).toEqual({ text: "", hits: {} });
  });
});

describe("scrubbed, the evidence", () => {
  it("counts each rule that changed the text, by name", () => {
    const text =
      "PASSWORD=a1 TOKEN=b2 sha 0123456789abcdef0123456789abcdef01234567";
    expect(scrubbed(text).hits).toEqual({ "labelled-value": 2, "long-hex": 1 });
  });

  it("does not count a match its rule decided to keep", () => {
    expect(scrubbed("max_tokens: 8192").hits).toEqual({});
  });

  it("holds rule names and counts only, never the text it removed", () => {
    const result = scrubbed("PASSWORD=hunter2hunter2");
    expect(JSON.stringify(result.hits)).not.toContain("hunter2");
  });
});

describe("rules are the caller's to change", () => {
  const fullSha = "50518d38088093b1b1b2f5321f5e77998b76610d";

  it("has unique names, in a fixed order that puts the PEM block first", () => {
    const names = DEFAULT_RULES.map((rule) => rule.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names[0]).toBe("pem-private-key");
  });

  it("drops a rule by name, so a caller that prints commits keeps them", () => {
    const withoutHex = DEFAULT_RULES.filter((rule) => rule.name !== "long-hex");
    expect(scrub(`merged ${fullSha}`)).toBe(`merged ${REDACTED}`);
    expect(scrub(`merged ${fullSha}`, withoutHex)).toBe(`merged ${fullSha}`);
  });

  it("takes a caller's own rule beside the defaults", () => {
    const ticket: ScrubRule = { name: "ticket", pattern: /\bTICKET-\d+\b/g };
    const result = scrubbed("see TICKET-42 and TICKET-7", [
      ...DEFAULT_RULES,
      ticket,
    ]);
    expect(result).toEqual({
      text: `see ${REDACTED} and ${REDACTED}`,
      hits: { ticket: 2 },
    });
  });

  it("lets a rule decide what replaces its match", () => {
    const half: ScrubRule = {
      name: "half",
      pattern: /\bid-(\d+)\b/g,
      replace: (_match, digits) => `id-${"#".repeat((digits ?? "").length)}`,
    };
    expect(scrubbed("id-12345", [half])).toEqual({
      text: "id-#####",
      hits: { half: 1 },
    });
  });

  it("refuses a pattern that is not global, which would redact only the first match", () => {
    const once: ScrubRule = { name: "once", pattern: /secret-\d+/ };
    expect(() => scrub("secret-1 secret-2", [once])).toThrow(
      'scrub rule "once" needs a global pattern (the g flag), or it would redact only the first match',
    );
  });

  it("with no rules, changes nothing", () => {
    expect(scrubbed("PASSWORD=hunter2", [])).toEqual({
      text: "PASSWORD=hunter2",
      hits: {},
    });
  });
});

// The caretaker feeds this untrusted issue text, so a crafted comment must not stall it.
describe("hostile input", () => {
  const hostile: [string, string][] = [
    ["a- repeated", "a-".repeat(50_000)],
    ["underscores", "_".repeat(100_000)],
    ["JWT openers", "eyJ.".repeat(20_000)],
    ["a label and a run of separators", `token${"=".repeat(100_000)}`],
    ["labels that each open a quote", 'token="'.repeat(15_000)],
    ["one open quote and a long tail", `password="${"x ".repeat(50_000)}`],
    [
      "many labels, one far quote",
      `${"token=' ".repeat(10_000)}${"y".repeat(50_000)}`,
    ],
    ["scheme openers", "a://".repeat(25_000)],
    ["userinfo with no host", `https://${"u:".repeat(50_000)}`],
    ["PEM openers with no end", "-----BEGIN PRIVATE KEY-----".repeat(4_000)],
    ["sk- openers", "sk-".repeat(30_000)],
    ["blob alphabet with dots", "aB3.".repeat(25_000)],
    ["JWT openers with no dot", "eyJ-".repeat(25_000)],
    ["JWT openers, two parts each", "eyJa.b-".repeat(15_000)],
    ["token labels with no separator", "token-".repeat(20_000)],
    ["password labels with no separator", "password_".repeat(12_000)],
    ["authorization labels with no separator", "authorization-".repeat(8_000)],
    ["an open quote and a run of escapes", `password="${"\\x".repeat(50_000)}`],
    ["labels that each open an escaped quote", 'secret=\\"'.repeat(12_000)],
    ["authorization headers, one per line", "Authorization: x\n".repeat(8_000)],
    ["URLs with no user", "a://:".repeat(20_000)],
    ["curl with no user flag", "curl ".repeat(20_000)],
    ["curl with an open quote after -u", `curl -u "${"x".repeat(60_000)}`],
    ["curl flags that end in u, no colon", "curl -su x ".repeat(9_000)],
    ["curl -u and a run of escapes", `curl -u "a:${"\\\\".repeat(40_000)}`],
    ["curl -u and a run of quotes", `curl -u a:${"\"'".repeat(30_000)}`],
    [
      "curl -u and quoted users with no colon",
      `curl -u ${'"a"'.repeat(30_000)}`,
    ],
    [
      "curl -u and plain user characters with no colon",
      `curl -u ${"a".repeat(100_000)}`,
    ],
    [
      "curl -u and a run of backslashes with no colon",
      `curl -u ${"\\\\a".repeat(40_000)}`,
    ],
    [
      "curl commands, each with a long user and no colon",
      `curl -u ${"a".repeat(300)} `.repeat(300),
    ],
    [
      "authorization and a run of quoted parameters",
      `Authorization: Token ${'a="b",'.repeat(15_000)}`,
    ],
    [
      "cookie labels with an equals sign and no value",
      "cookie=".repeat(14_000),
    ],
    [
      "a credential label and a long open bracket",
      `secret={${"a ".repeat(50_000)}`,
    ],
    ["flags with underscores and no value", "--db_password_".repeat(7_000)],
    ["curl and user flags with no colon", "curl -u x ".repeat(10_000)],
    ["password flags with no value", "--password ".repeat(9_000)],
    ["cookie labels with no separator", "cookie-".repeat(14_000)],
    ["JWT openers after hyphens, one dot each", "x-eyJa.".repeat(15_000)],
    ["JWT openers after underscores", "_eyJ".repeat(25_000)],
    ["port URLs with no space between them", "http://h:1/a@".repeat(8_000)],
    ["passwords that never reach an @", "s://u:p/".repeat(12_000)],
    ["escaped quotes of mixed depth", `secret=\\"${'\\\\\\" '.repeat(20_000)}`],
    ["a URL and a long run with no @", `https://u:${"p/".repeat(50_000)}`],
  ];
  for (const [label, text] of hostile) {
    it(`stays fast on ${label}`, () => {
      // The fastest of three. A regex that backtracks without end is slow
      // every time, and a runner sharing its cores is slow only sometimes:
      // one run could not tell the two apart, and failed for the second.
      const times = [0, 1, 2].map(() => {
        const started = performance.now();
        scrub(text);
        return performance.now() - started;
      });
      // A second, where this was 200ms. Measured on 2026-12-20, the slowest
      // of these grows in step with its input (48ms here at this size, 95ms
      // at twice it) and takes about 205ms on a hosted runner, four times
      // slower than a laptop: the old budget failed honest code there. A
      // pattern that rescans from every position would take seconds at
      // these sizes on any machine, so a second still catches it.
      expect(Math.min(...times)).toBeLessThan(1_000);
    });
  }
});
