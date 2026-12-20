import { describe, expect, it } from "vitest";
import { checkFact, hostId, unitId, type Fact } from "../facts";
import {
  homeAgentsRule,
  launchdRule,
  type RawJob,
  type RawLaunchd,
} from "./launchd";
import { RULES } from "./registry";

const job = (over: Partial<RawJob> = {}): RawJob => ({
  enable: true,
  program: "/bin/tool",
  keepAlive: null,
  runAtLoad: null,
  interval: null,
  calendar: false,
  watchPaths: 0,
  user: null,
  fingerprint: "f1",
  ...over,
});

const said = (facts: Fact[], subject: string, predicate: string): unknown[] =>
  facts.filter((fact) => fact.subject === subject && fact.predicate === predicate)
       .map((fact) => fact.object);

const LAUNCHD: RawLaunchd = {
  daemons: { "nix-daemon": job({ keepAlive: true, program: "/bin/sh" }) },
  agents: {},
  user: { tray: job({ runAtLoad: true }) },
};

describe("the launchd rule", () => {
  const facts = launchdRule.derive("martinez", LAUNCHD, "r1");
  const daemon = unitId("martinez", "nix-daemon.daemon");
  const agent = unitId("martinez", "tray.agent");

  it("makes a daemon a unit on its host", () => {
    expect(said(facts, daemon, "is")).toEqual(["daemon"]);
    expect(said(facts, daemon, "on")).toEqual([hostId("martinez")]);
    expect(said(facts, daemon, "exec")).toEqual(["/bin/sh"]);
    expect(said(facts, daemon, "fingerprint")).toEqual(["f1"]);
  });

  it("calls a kept-alive job running and any other a oneshot", () => {
    expect(said(facts, daemon, "lifecycle")).toEqual(["running"]);
    expect(said(facts, agent, "lifecycle")).toEqual(["oneshot"]);
  });

  it("makes a user agent an agent", () => {
    expect(said(facts, agent, "is")).toEqual(["agent"]);
    expect(said(facts, agent, "schedule")).toEqual(["at load"]);
  });

  it("gives only facts the vocabulary allows, in a stable order", () => {
    for (const fact of facts) expect(() => checkFact(fact)).not.toThrow();
    expect(launchdRule.derive("martinez", LAUNCHD, "r1")).toEqual(facts);
  });
});

describe("the home agents rule", () => {
  const raw = {
    matt: {
      publish: job({ interval: 900, watchPaths: 3 }),
      colima: job({ keepAlive: { SuccessfulExit: false }, runAtLoad: true }),
      secrets: job({ keepAlive: false, runAtLoad: true }),
      nightly: job({ calendar: true }),
      idle: job(),
      bare: job({ program: null }),
      off: job({ enable: false }),
    },
    sam: { publish: job() },
  };
  const facts = homeAgentsRule.derive("martinez", raw, "r1");
  const agent = (name: string): string => unitId("martinez", `${name}.agent`);

  it("says who an agent runs as", () => {
    expect(said(facts, agent("publish"), "runs-as")).toEqual(["matt"]);
  });

  it("says everything that starts an agent", () => {
    expect(said(facts, agent("publish"), "schedule")).toEqual([
      "every 900s, 3 watched paths",
    ]);
    expect(said(facts, agent("nightly"), "schedule")).toEqual([
      "on a calendar",
    ]);
    expect(said(facts, agent("idle"), "schedule")).toEqual(["on demand"]);
  });

  it("reads a keep-alive condition set as kept alive, and false as not", () => {
    expect(said(facts, agent("colima"), "lifecycle")).toEqual(["running"]);
    expect(said(facts, agent("secrets"), "lifecycle")).toEqual(["oneshot"]);
  });

  it("keeps an agent with no program, without an exec fact", () => {
    expect(said(facts, agent("bare"), "is")).toEqual(["agent"]);
    expect(said(facts, agent("bare"), "exec")).toEqual([]);
  });

  it("leaves a disabled agent undefined and says why", () => {
    expect(said(facts, agent("off"), "is")).toEqual([]);
    expect(said(facts, agent("off"), "skipped")).toEqual(["agent disabled"]);
  });

  it("names a second user's agent of the same name after the user", () => {
    expect(said(facts, agent("publish@sam"), "runs-as")).toEqual(["sam"]);
    expect(said(facts, agent("publish"), "runs-as")).toEqual(["matt"]);
  });

  it("gives only facts the vocabulary allows", () => {
    for (const fact of facts) expect(() => checkFact(fact)).not.toThrow();
  });
});

describe("the registry", () => {
  it("has rules for a Mac", () => {
    expect(
      RULES.filter((rule) => rule.platform === "darwin").map(
        (rule) => rule.name,
      ),
    ).toEqual(["launchd", "home-agents"]);
  });

  it("asks Nix for a program and never for its arguments", () => {
    for (const rule of [launchdRule, homeAgentsRule]) {
      // Read once, into a local, and only its head is returned.
      expect(rule.reads.apply.split("ProgramArguments")).toHaveLength(2);
      expect(rule.reads.apply).toContain("builtins.head arguments");
    }
  });
});
