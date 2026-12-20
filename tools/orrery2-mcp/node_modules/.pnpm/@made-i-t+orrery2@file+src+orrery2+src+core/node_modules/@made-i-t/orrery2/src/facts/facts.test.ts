import { describe, expect, it } from "vitest";
import {
  checkFact,
  cleanFlakeRef,
  factKey,
  hostId,
  moduleId,
  parseId,
  sanitizeFact,
  unitId,
  REDACTED,
  type Fact,
} from "./index";

const declared = { kind: "declared", rev: "abc" } as const;
const fact = (
  subject: string,
  predicate: string,
  object: Fact["object"],
): Fact => ({
  subject,
  predicate: predicate as Fact["predicate"],
  object,
  source: declared,
});

describe("ids", () => {
  it("round-trips a unit, keeping its suffix and every odd character", () => {
    for (const unit of [
      "caddy.service",
      "systemd-fsck@.service",
      "a\\x2db.service",
      "multi-user.target",
    ]) {
      expect(parseId(unitId("vik", unit))).toEqual({
        kind: "unit",
        host: "vik",
        name: unit,
      });
    }
  });

  it("keeps a module's slashes and has no host", () => {
    expect(parseId(moduleId("nix/nixos/caddy.nix"))).toEqual({
      kind: "module",
      host: null,
      name: "nix/nixos/caddy.nix",
    });
    expect(parseId(hostId("vik"))).toEqual({
      kind: "host",
      host: null,
      name: "vik",
    });
  });

  it("refuses an id with no kind, or a kind it does not know", () => {
    expect(() => parseId("caddy")).toThrow(/no kind/);
    expect(() => parseId("gizmo:vik/x")).toThrow(/unknown kind/);
  });
});

describe("checkFact", () => {
  it("accepts a relation between ids and an attribute with a value", () => {
    expect(
      checkFact(
        fact(
          unitId("vik", "a.service"),
          "requires",
          unitId("vik", "b.service"),
        ),
      ),
    ).toBeNull();
    expect(
      checkFact(fact(unitId("vik", "a.service"), "description", "a thing")),
    ).toBeNull();
    expect(
      checkFact(fact(unitId("vik", "a.service"), "restart-if-changed", false)),
    ).toBeNull();
  });

  it("refuses a predicate nobody registered", () => {
    expect(
      checkFact(fact(unitId("vik", "a.service"), "vibes", "good")),
    ).toMatch(/unregistered predicate vibes/);
  });

  it("refuses a value where an id is owed, and an id-less relation", () => {
    expect(
      checkFact(fact(unitId("vik", "a.service"), "requires", "b.service")),
    ).toMatch(/requires .* owes an id/);
    expect(checkFact(fact(unitId("vik", "a.service"), "requires", 3))).toMatch(
      /owes an id/,
    );
  });

  it("refuses a subject that is not an id", () => {
    expect(checkFact(fact("a.service", "description", "x"))).toMatch(/subject/);
  });
});

describe("sanitizeFact", () => {
  it("drops the hash from a store path and keeps the name", () => {
    const raw = fact(
      unitId("vik", "a.service"),
      "exec",
      "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-caretaker-run/bin/run --flag",
    );
    expect(sanitizeFact(raw).object).toBe(
      "<store>/caretaker-run/bin/run --flag",
    );
  });

  it("removes a username from a home path, on either platform", () => {
    expect(
      sanitizeFact(
        fact(
          unitId("m", "a.service"),
          "exec",
          "/Users/someone/bin/x /home/other/y",
        ),
      ).object,
    ).toBe("~/bin/x ~/y");
  });

  it("redacts a value that points at a secret, and keeps what kind of fact it was", () => {
    const cleaned = sanitizeFact(
      fact(
        unitId("vik", "a.service"),
        "exec",
        "/bin/x --password-file /run/secrets/db_pw",
      ),
    );
    expect([cleaned.predicate, cleaned.object]).toEqual(["exec", REDACTED]);
    expect(
      sanitizeFact(
        fact(
          unitId("vik", "a.service"),
          "exec",
          "x -/run/credentials/a.service/key",
        ),
      ).object,
    ).toBe(REDACTED);
  });

  // A second line of defence for free text. The first is that rules keep no
  // free text they can avoid: a unit's arguments never reach a fact at all.
  it("redacts a secret written inline in text it does keep", () => {
    const clean = (text: string) =>
      sanitizeFact(fact(unitId("vik", "a.service"), "exec", text)).object;
    expect(clean("/bin/app --token abc123 --port 8443")).toBe(
      `/bin/app --token ${REDACTED} --port 8443`,
    );
    expect(clean("/bin/app --api-key=abc123 -v")).toBe(
      `/bin/app --api-key=${REDACTED} -v`,
    );
    expect(clean("env DB_PASSWORD=hunter2 MODE=fast /bin/app")).toBe(
      `env DB_PASSWORD=${REDACTED} MODE=fast /bin/app`,
    );
    expect(
      clean("/bin/app --db postgres://app:hunter2@db.internal:5432/app"),
    ).toBe(`/bin/app --db postgres://${REDACTED}@db.internal:5432/app`);
    expect(clean("cache at redis://:hunter2@cache:6379")).toBe(
      `cache at redis://${REDACTED}@cache:6379`,
    );
    expect(clean("/bin/app --dsn postgres://app@db/app")).toBe(
      `/bin/app --dsn ${REDACTED}`,
    );
    expect(clean("curl -H 'Authorization: Bearer abc.def.ghi' https://x")).toBe(
      `curl -H 'Authorization: ${REDACTED}' https://x`,
    );
    for (const said of [
      clean("/bin/app --token abc123"),
      clean("env DB_PASSWORD=hunter2 x"),
      clean("x postgres://app:hunter2@db"),
    ]) {
      expect(String(said)).not.toMatch(/abc123|hunter2/);
    }
  });

  it("does not mistake an ordinary flag or assignment for a secret", () => {
    const clean = (text: string) =>
      sanitizeFact(fact(unitId("vik", "a.service"), "exec", text)).object;
    expect(clean("/bin/app --port 8443 --config /etc/app.toml MODE=fast")).toBe(
      "/bin/app --port 8443 --config /etc/app.toml MODE=fast",
    );
    expect(clean("caddy run --environ --config https://example.test/c")).toBe(
      "caddy run --environ --config https://example.test/c",
    );
  });

  it("leaves ids, booleans and plain text alone, and scrubs an inferred fact's evidence", () => {
    const plain = fact(
      unitId("vik", "a.service"),
      "requires",
      unitId("vik", "b.service"),
    );
    expect(sanitizeFact(plain)).toEqual(plain);
    expect(
      sanitizeFact(
        fact(unitId("vik", "a.service"), "restart-if-changed", false),
      ).object,
    ).toBe(false);
    const inferred: Fact = {
      subject: unitId("vik", "a.service"),
      predicate: "after",
      object: unitId("vik", "b.service"),
      source: {
        kind: "inferred",
        rev: "abc",
        rule: "r",
        evidence: "TOKEN=/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-x/y",
      },
    };
    expect(sanitizeFact(inferred).source).toEqual({
      kind: "inferred",
      rev: "abc",
      rule: "r",
      evidence: REDACTED,
    });
  });

  // Text from a flake is printed to a terminal and drawn in a browser.
  it("replaces control characters, so text from a flake cannot drive a terminal", () => {
    const raw = fact(
      unitId("vik", "a.service"),
      "description",
      "fine\u001b[2J\u001b]0;owned\u0007 then\r\nnext\u009b31m",
    );
    expect(sanitizeFact(raw).object).toBe("fine?[2J?]0;owned? then??next?31m");
    expect(
      sanitizeFact(
        fact(
          unitId("vik", "a.service"),
          "description",
          "tabs\tand caf\u00e9 stay",
        ),
      ).object,
    ).toBe("tabs and caf\u00e9 stay");
  });

  it("cleans a name inside an id as well, since Nix lets an attribute be named anything", () => {
    const raw = fact(
      unitId("vik", "odd\u001b[31m.service"),
      "requires",
      unitId("vik", "b\u0007.service"),
    );
    expect([sanitizeFact(raw).subject, sanitizeFact(raw).object]).toEqual([
      unitId("vik", "odd?[31m.service"),
      unitId("vik", "b?.service"),
    ]);
  });

  it("treats an attribute as text even when it reads like an id", () => {
    const raw = fact(
      unitId("vik", "a.service"),
      "description",
      "module:/Users/someone/x/nix/a.nix",
    );
    expect(sanitizeFact(raw).object).toBe("module:~/x/nix/a.nix");
  });

  it("turns a module's store or home path into the path inside the repo", () => {
    const stored = fact(
      unitId("vik", "a.service"),
      "declared-in",
      moduleId(
        "/nix/store/j78clnywnai1b6rirmsk9i93vjfrbqca-source/nix/nixos/a.nix",
      ),
    );
    expect(sanitizeFact(stored).object).toBe(moduleId("nix/nixos/a.nix"));
    const module = fact(
      moduleId("/Users/someone/code/repo/nix/nixos/a.nix"),
      "is",
      "module",
    );
    expect(sanitizeFact(module).subject).toBe(moduleId("nix/nixos/a.nix"));
  });
});

describe("factKey", () => {
  it("is the same for one statement from two sources, and differs when anything stated differs", () => {
    const a = fact(
      unitId("vik", "a.service"),
      "wants",
      unitId("vik", "b.service"),
    );
    const later: Fact = { ...a, source: { kind: "declared", rev: "def" } };
    expect(factKey(a)).toBe(factKey(later));
    expect(factKey(a)).not.toBe(factKey({ ...a, predicate: "requires" }));
    expect(factKey(fact("unit:vik/a.service", "description", "1"))).not.toBe(
      factKey(fact("unit:vik/a.service", "description", 1)),
    );
  });
});

describe("cleanFlakeRef", () => {
  it("removes a credential from a flake URL, in the userinfo or in the query", () => {
    expect(
      cleanFlakeRef(
        "git+https://someone:ghp_abc123@example.test/org/fleet?dir=nix",
      ),
    ).toBe(`git+https://${REDACTED}@example.test/org/fleet?dir=nix`);
    expect(cleanFlakeRef("git+https://ghp_abc123@example.test/org/fleet")).toBe(
      `git+https://${REDACTED}@example.test/org/fleet`,
    );
    expect(
      cleanFlakeRef(
        "https://example.test/fleet.tar.gz?access_token=abc123&dir=nix",
      ),
    ).toBe(
      `https://example.test/fleet.tar.gz?access_token=${REDACTED}&dir=nix`,
    );
    // Only parameters known to be harmless keep their values.
    expect(
      cleanFlakeRef(
        "git+https://example.test/fleet?ref=main&rev=abc&k=abc123&dir=nix&shallow=1",
      ),
    ).toBe(
      `git+https://example.test/fleet?ref=main&rev=abc&k=${REDACTED}&dir=nix&shallow=1`,
    );
  });

  it("removes a username from a local path and leaves an ordinary ref alone", () => {
    expect(cleanFlakeRef("/Users/someone/code/fleet/nix")).toBe(
      "~/code/fleet/nix",
    );
    expect(cleanFlakeRef("github:org/fleet?dir=nix")).toBe(
      "github:org/fleet?dir=nix",
    );
    expect(cleanFlakeRef("git+ssh://git@example.test/org/fleet")).toBe(
      "git+ssh://git@example.test/org/fleet",
    );
  });
});
