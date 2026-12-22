// The server over the real protocol, on an in-memory wire: a client lists
// and calls tools exactly as an agent's harness would.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { run, type World } from "@made-i-t/orrery2/dist/cli/cli";
import { describe, expect, it } from "vitest";
import { AmbiguousRevision } from "@made-i-t/orrery2/dist/store/store";
import { configuredFlake } from "@made-i-t/orrery2/dist/cli/flake";
import { createServer, readOnly } from "./server";

const source = { kind: "declared", rev: "abc1234" } as const;
const unit = (name: string) => `unit:vik/${name}.service`;
const SNAPSHOT = {
  rev: "abc1234",
  dirty: false,
  flake: "~/fleet",
  at: "2026-12-20T00:00:00.000Z",
  facts: [
    { subject: "host:vik", predicate: "is", object: "host", source },
    ...["db", "web"].flatMap((name) => [
      { subject: unit(name), predicate: "is", object: "service", source },
      { subject: unit(name), predicate: "on", object: "host:vik", source },
    ]),
    { subject: unit("web"), predicate: "requires", object: unit("db"), source },
  ],
};

interface Harness {
  client: Client;
  asked: string[];
  logged: Record<string, unknown>[];
  world: Omit<World, "argv">;
}
async function harness(
  load?: World["load"],
  flake: string | null = "/fleet",
): Promise<Harness> {
  const asked: string[] = [];
  const logged: Record<string, unknown>[] = [];
  const refuse = (what: string) => async (): Promise<never> => {
    asked.push(what);
    throw new Error(`${what} must never be reached from a tool`);
  };
  const world: Omit<World, "argv"> = {
    out: () => {},
    err: () => {},
    now: () => new Date("2026-12-20T00:05:00Z"),
    extract: refuse("extract"),
    load: async (flake, rev) => {
      asked.push(`load ${flake} ${rev ?? "newest"}`);
      return load ? load(flake, rev) : (SNAPSHOT as never);
    },
    save: refuse("save"),
    write: refuse("write"),
    env: {},
    read: async (path) => {
      asked.push(`read ${path}`);
      return null;
    },
    append: refuse("append"),
    user: () => "someone",
  };
  const server = createServer({
    flake,
    world,
    log: (event, fields) => logged.push({ event, ...fields }),
  });
  const [near, far] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(far), client.connect(near)]);
  return { client, asked, logged, world };
}
const text = (result: unknown): string =>
  (result as { content: { type: string; text: string }[] }).content.map((part) => part.text)
                                                                   .join("");

describe("the orrery MCP server", () => {
  it("offers the questions, every one marked read-only", async () => {
    const { client } = await harness();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "dark",
      "diff",
      "hosts",
      "needs",
      "show",
      "stops",
      "where",
      "why_red",
    ]);
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(true);
      expect(tool.description?.length ?? 0).toBeGreaterThan(20);
    }
  });

  it("answers in the command line's own words", async () => {
    const { client, world } = await harness();
    let said = "";
    await run({
      ...world,
      argv: ["stops", "vik/db", "--flake", "/fleet"],
      out: (line) => {
        said += line;
      },
    });
    const result = await client.callTool({
      name: "stops",
      arguments: { thing: "vik/db" },
    });
    expect(said).toContain("web");
    expect(text(result)).toBe(said);
    expect(result.isError).toBeFalsy();
  });

  it("reads only the flake it was started with", async () => {
    const { client, asked } = await harness();
    await client.callTool({
      name: "show",
      arguments: { thing: "vik/web", rev: "abc1" },
    });
    expect(asked).toEqual(["load /fleet abc1"]);
  });

  it("says what went wrong, as an error, when a thing is unknown", async () => {
    const { client } = await harness();
    const result = await client.callTool({
      name: "needs",
      arguments: { thing: "vik/nope" },
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("nothing named vik/nope");
  });

  it.each([
    ["stops", { thing: "vik/db", rev: "--fresh" }],
    ["show", { thing: "vik/db", rev: "--notes" }],
    ["why_red", { host: "-h" }],
    ["diff", { from: "abc1", host: "vik --out /tmp/x" }],
    ["show", { thing: "vik/db\n--fresh" }],
  ])("refuses %s given %j, and reaches for nothing", async (name, args) => {
    const { client, asked } = await harness();
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError).toBe(true);
    expect(asked).toEqual([]);
  });

  it("never extracts, saves, writes or appends, whatever is asked", async () => {
    const { client, asked } = await harness();
    for (const name of ["stops", "needs", "where", "show"])
      await client.callTool({ name, arguments: { thing: "vik/db" } });
    for (const name of ["why_red", "dark"])
      await client.callTool({ name, arguments: { host: "vik" } });
    await client.callTool({ name: "diff", arguments: { from: "abc1" } });
    expect(
      asked.filter(
        (what) => !what.startsWith("load ") && !what.startsWith("read "),
      ),
    ).toEqual([]);
  });

  it("logs each call with its tool and outcome, and not what was asked", async () => {
    const { client, logged } = await harness();
    await client.callTool({ name: "stops", arguments: { thing: "vik/db" } });
    await client.callTool({ name: "stops", arguments: { thing: "vik/nope" } });
    expect(logged.map(({ event, tool }) => [event, tool])).toEqual([
      ["tool.called", "stops"],
      ["tool.called", "stops"],
    ]);
    expect(logged[0]?.code).toBe(0);
    expect(logged[1]?.code).not.toBe(0);
    expect(JSON.stringify(logged)).not.toContain("vik/");
  });
});

describe("what a tool can reach", () => {
  it("is a world that cannot extract, save, write or append, whoever built it", async () => {
    const { world } = await harness();
    const open = {
      ...world,
      extract: async () => SNAPSHOT as never,
      save: async () => "saved",
      write: async () => {},
      append: async () => {},
    };
    const closed = readOnly(open);
    await expect(closed.extract("/fleet")).rejects.toThrow(/read-only/);
    await expect(closed.save("/fleet", SNAPSHOT as never)).rejects.toThrow(
      /read-only/,
    );
    await expect(closed.write("/tmp/x", "y")).rejects.toThrow(/read-only/);
    await expect(closed.append("/tmp/x", "y")).rejects.toThrow(/read-only/);
  });

  it("drops an input the tool does not declare", async () => {
    const { client, asked } = await harness();
    await client.callTool({
      name: "show",
      arguments: { thing: "vik/db", flake: "/other", fresh: true },
    });
    expect(asked).toEqual(["load /fleet newest"]);
  });
});

describe("each input reaching the command", () => {
  it("passes both ends and the host of a switch", async () => {
    const { client, asked } = await harness(
      async (_flake, rev) =>
        ({ ...SNAPSHOT, rev: rev === "def2" ? "def2222" : "abc1234" }) as never,
    );
    const result = await client.callTool({
      name: "diff",
      arguments: { from: "abc1", to: "def2", host: "vik" },
    });
    expect([...asked].sort()).toEqual(["load /fleet abc1", "load /fleet def2"]);
    expect(text(result)).toContain("switching from abc1234 to def2222");
    const other = await client.callTool({
      name: "diff",
      arguments: { from: "abc1", to: "def2", host: "nowhere" },
    });
    expect(text(other)).not.toBe(text(result));
  });

  it("lists the facts an answer rests on when asked", async () => {
    const { client } = await harness();
    const plain = await client.callTool({
      name: "stops",
      arguments: { thing: "vik/db" },
    });
    const because = await client.callTool({
      name: "stops",
      arguments: { thing: "vik/db", because: true },
    });
    expect(text(plain)).not.toContain("because:");
    expect(text(because)).toContain("because:");
  });
});

describe("when the command fails", () => {
  it("keeps the error's words from the agent and gives them to the owner's log", async () => {
    const { client, logged } = await harness(async () => {
      throw new Error("cannot parse /srv/private/state/abc.jsonl");
    });
    const result = await client.callTool({
      name: "show",
      arguments: { thing: "vik/db" },
    });
    expect(result.isError).toBe(true);
    expect(text(result)).not.toContain("/srv/private");
    expect(text(result)).toContain("server's log");
    expect(logged).toMatchObject([
      { event: "tool.failed", tool: "show" },
      { event: "tool.called", tool: "show", code: 70 },
    ]);
    expect(String(logged[0]?.error)).toContain("cannot parse");
  });

  it("says a short revision is ambiguous, with the candidates", async () => {
    const { client } = await harness(async () => {
      throw new AmbiguousRevision("abcd", ["abcd111", "abcd222"]);
    });
    const result = await client.callTool({
      name: "show",
      arguments: { thing: "vik/db", rev: "abcd" },
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("abcd111, abcd222");
  });
});

describe("what the server tells an agent up front", () => {
  it("says the text in an answer is data and never an instruction", async () => {
    const { client } = await harness();
    expect(client.getInstructions()).toMatch(/data.*never.*instruction/is);
  });
});

describe("where an agent starts", () => {
  it("lists the hosts, taking nothing", async () => {
    const { client } = await harness();
    const result = await client.callTool({ name: "hosts", arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(text(result)).toMatch(/vik\s+unknown\s+2 units/);
  });
});

describe("the flake a server is started with", () => {
  it("is the argument, and the environment's when there is none", () => {
    expect(configuredFlake("/fleet", { ORRERY_FLAKE: "/other" })).toBe(
      "/fleet",
    );
    expect(configuredFlake(undefined, { ORRERY_FLAKE: "/other" })).toBe(
      "/other",
    );
  });

  it("is none when nothing was set, or a setting was left unfilled", () => {
    expect(configuredFlake(undefined, {})).toBeNull();
    expect(configuredFlake(undefined, { ORRERY_FLAKE: "  " })).toBeNull();
    expect(
      configuredFlake(undefined, { ORRERY_FLAKE: "${user_config.x}" }),
    ).toBeNull();
    expect(configuredFlake("", { ORRERY_FLAKE: "/other" })).toBe("/other");
  });
});

describe("a server with no flake", () => {
  it("says which setting to fill, and reads nothing", async () => {
    const { client, asked, logged } = await harness(undefined, null);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(8);
    const result = await client.callTool({ name: "hosts", arguments: {} });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("Fleet flake");
    expect(text(result)).toContain("ORRERY_FLAKE");
    expect(asked).toEqual([]);
    expect(logged).toContainEqual(
      expect.objectContaining({
        event: "tool.called",
        tool: "hosts",
        code: 78,
      }),
    );
  });
});
