// Gaps a fresh review found in what reaches a snapshot.
import { describe, expect, it } from "vitest";
import { cleanFlakeRef, sanitizeFact, unitId, type Fact } from "./index";

const fact = (
  subject: string,
  predicate: string,
  object: Fact["object"],
): Fact => ({
  subject,
  predicate: predicate as Fact["predicate"],
  object,
  source: { kind: "declared", rev: "r" },
});
const clean = (text: string) =>
  sanitizeFact(fact(unitId("vik", "a.service"), "description", text)).object;

describe("usernames and store hashes", () => {
  it("removes a username with nothing after it", () => {
    expect(clean("Sync /home/alice")).toBe("Sync ~");
    expect(clean("from '/Users/alice' nightly")).toBe("from '~' nightly");
    expect(cleanFlakeRef("/Users/alice")).toBe("~");
  });

  it("removes a store hash and a home path from inside an id", () => {
    const odd = fact(
      unitId("vik", "a.service"),
      "requires",
      "unit:vik//nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-foo/x.service",
    );
    expect(String(sanitizeFact(odd).object)).not.toContain(
      "j78clnywnai1b6rirmsk9i93vjfrbqca",
    );
    expect(
      String(
        sanitizeFact(fact("unit:vik//home/alice/x.service", "is", "service"))
          .subject,
      ),
    ).not.toContain("alice");
  });
});
