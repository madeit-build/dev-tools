import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { checkFact, compareFacts, hostId, unitId, type Fact } from "../facts";
import { launchdRule, type RawDarwin, type RawJob } from "./launchd";
import { RULES } from "./registry";

const job = (over: Partial<RawJob> = {}): RawJob => ({
  enable: true,
  program: "/bin/tool",
  keepAlive: false,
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
const unit = (name: string): string => unitId("mac", name);
const derive = (raw: Partial<RawDarwin>): Fact[] =>
  launchdRule.derive(
    "mac",
    { daemons: {}, agents: {}, user: {}, home: null, ...raw },
    "r1",
  );

describe("a Mac's own launchd jobs", () => {
  const facts = derive({
    daemons: { "nix-daemon": job({ keepAlive: true, program: "/bin/sh" }) },
    agents: { menu: job({ fingerprint: "system" }) },
    user: { tray: job({ runAtLoad: true }) },
  });

  it("makes a daemon a unit on its host", () => {
    const daemon = unit("nix-daemon.daemon");
    expect(said(facts, daemon, "is")).toEqual(["daemon"]);
    expect(said(facts, daemon, "on")).toEqual([hostId("mac")]);
    expect(said(facts, daemon, "exec")).toEqual(["/bin/sh"]);
    expect(said(facts, daemon, "fingerprint")).toEqual(["f1"]);
  });

  it("calls a kept-alive job running and any other a oneshot", () => {
    expect(said(facts, unit("nix-daemon.daemon"), "lifecycle")).toEqual([
      "running",
    ]);
    expect(said(facts, unit("tray.agent"), "lifecycle")).toEqual(["oneshot"]);
  });

  it("says what starts a job, and nothing for one only kept alive", () => {
    expect(said(facts, unit("tray.agent"), "schedule")).toEqual(["at load"]);
    expect(said(facts, unit("nix-daemon.daemon"), "schedule")).toEqual([]);
  });

  it("reads system agents as well as user agents", () => {
    expect(said(facts, unit("menu.agent"), "is")).toEqual(["agent"]);
  });

  it("gives only facts the vocabulary allows, sorted", () => {
    for (const fact of facts) expect(() => checkFact(fact)).not.toThrow();
    expect(facts).toEqual([...facts].sort(compareFacts));
    expect(facts.length).toBeGreaterThan(10);
  });

  it("needs no home-manager, and calls its absence no gap", () => {
    expect(said(facts, unit("nix-daemon.daemon"), "is")).toEqual(["daemon"]);
    expect(facts.filter((fact) => fact.predicate === "skipped")).toEqual([]);
  });
});

describe("home-manager's agents", () => {
  const facts = derive({
    home: {
      matt: {
        publish: job({ interval: 900, watchPaths: 3 }),
        colima: job({ keepAlive: true, runAtLoad: true }),
        nightly: job({ calendar: true }),
        idle: job(),
        bare: job({ program: null }),
        off: job({ enable: false }),
      },
      sam: { publish: job() },
    },
  });
  const agent = (name: string): string => unit(`${name}.agent`);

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
    expect(said(facts, agent("colima"), "schedule")).toEqual(["at load"]);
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
});

describe("two jobs of one name", () => {
  const one = (facts: Fact[], id: string): void => {
    expect(said(facts, id, "is")).toHaveLength(1);
    expect(said(facts, id, "fingerprint")).toHaveLength(1);
  };

  it("keeps a system agent and a user agent apart", () => {
    const facts = derive({
      agents: { x: job({ fingerprint: "system" }) },
      user: { x: job({ fingerprint: "user" }) },
    });
    expect(said(facts, unit("x.agent"), "fingerprint")).toEqual(["system"]);
    expect(said(facts, unit("x@user.agent"), "fingerprint")).toEqual(["user"]);
  });

  it("keeps a user agent and a home-manager agent apart", () => {
    const facts = derive({
      user: { x: job({ fingerprint: "user" }) },
      home: { matt: { x: job({ fingerprint: "home" }) } },
    });
    expect(said(facts, unit("x.agent"), "fingerprint")).toEqual(["user"]);
    expect(said(facts, unit("x@matt.agent"), "fingerprint")).toEqual(["home"]);
  });

  it("finds a free name when the renamed one is taken too", () => {
    const facts = derive({
      home: {
        matt: { publish: job(), "publish@sam": job() },
        sam: { publish: job({ fingerprint: "sams" }) },
      },
    });
    one(facts, unit("publish.agent"));
    one(facts, unit("publish@sam.agent"));
    expect(said(facts, unit("publish@sam-2.agent"), "fingerprint")).toEqual([
      "sams",
    ]);
  });
});

describe("the registry", () => {
  it("has one rule for a Mac", () => {
    expect(
      RULES.filter((rule) => rule.platform === "darwin").map(
        (rule) => rule.name,
      ),
    ).toEqual(["launchd"]);
  });
});

const available = await promisify(execFile)("nix", ["--version"]).then(
  () => true,
  () => false,
);

// The projection itself, run by Nix on a config somebody wrote down: the
// only proof of what leaves the evaluation.
describe.runIf(available)("the projection, evaluated", () => {
  const CONFIG = `{
    launchd.daemons.d.serviceConfig = {
      ProgramArguments = [ "/bin/sh" "-c" "tool --token hunter2" ];
      KeepAlive = { PathState = { "/Users/someone/private" = true; }; };
      RunAtLoad = null; StartInterval = null; StartCalendarInterval = null;
      WatchPaths = null; UserName = null; Program = null;
    };
    launchd.agents = { };
    launchd.user.agents = { };
    home-manager.users.matt.launchd = {
      enable = true;
      agents.a = { enable = true; config = {
        Program = "/bin/prog"; ProgramArguments = [ "ignored" "--secret" ];
        KeepAlive = false; StartCalendarInterval = [ ]; WatchPaths = [ "/a" "/b" ];
      }; };
    };
    home-manager.users.sam.launchd = {
      enable = false;
      agents.b = { enable = true; config = { ProgramArguments = [ "/bin/b" ]; }; };
    };
  }`;
  const evaluate = async (config: string): Promise<RawDarwin> => {
    const { stdout } = await promisify(execFile)("nix", [
      "eval",
      "--json",
      "--expr",
      `(${launchdRule.reads.apply}) ${config}`,
    ]);
    return JSON.parse(stdout) as RawDarwin;
  };

  it("returns a program and never an argument or a keep-alive condition", async () => {
    const text = JSON.stringify(await evaluate(CONFIG));
    expect(text).toContain("/bin/sh");
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("--secret");
    expect(text).not.toContain("private");
  }, 120_000);

  it("reads each field as the rule takes it", async () => {
    const raw = await evaluate(CONFIG);
    expect(raw.daemons.d).toMatchObject({
      program: "/bin/sh",
      keepAlive: true,
      calendar: false,
      watchPaths: 0,
    });
    expect(raw.home?.matt?.a).toMatchObject({
      enable: true,
      program: "/bin/prog",
      keepAlive: false,
      calendar: false,
      watchPaths: 2,
    });
    expect(raw.home?.sam?.b?.enable).toBe(false);
  }, 120_000);

  it("gives null for home when the config has no home-manager", async () => {
    const raw = await evaluate(
      "{ launchd = { daemons = { }; agents = { }; user.agents = { }; }; }",
    );
    expect(raw.home).toBeNull();
  }, 120_000);
});
