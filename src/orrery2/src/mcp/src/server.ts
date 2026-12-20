import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { run, type World } from "@made-i-t/orrery2/dist/cli/cli";
import { z } from "zod";

export interface Options {
  // The one flake this server answers about, fixed when it starts. A tool
  // cannot name another: reading a flake can mean evaluating it.
  flake: string;
  world: Omit<World, "argv">;
  log(event: string, fields: Record<string, unknown>): void;
}

// A word bound for the command line: no leading dash, so it cannot be read
// as a flag, and no whitespace or control character.
const word = (about: string) =>
  z.string()
   .regex(/^[^-\s\p{Cc}][^\s\p{Cc}]*$/u, "one word, not starting with a dash")
   .max(300)
   .describe(about);

const THING =
  'A unit as host/name, such as "vik/caddy" (".service", ".agent" or ".daemon" may be left off), or a host name.';
const REV =
  "A revision of the flake that has a snapshot, or its first characters. Newest when left out.";

const thing = {
  thing: word(THING),
  rev: word(REV).optional(),
  because: z.boolean()
            .optional()
            .describe("Also list the facts the answer rests on."),
};
const host = { host: word("A host name, such as vik.") };
const change = {
  from: word("The revision a host runs now."),
  to: word(
    "The revision it would switch to. Newest snapshot when left out.",
  ).optional(),
  host: word("One host. Every host when left out.").optional(),
};

// Checked against the tool's schema by the SDK before a handler sees it.
type Input = Record<string, unknown>;
interface Tool {
  name: string;
  title: string;
  description: string;
  input: Record<string, z.ZodType>;
  argv(input: Input): string[];
}

const about =
  (command: string) =>
  (input: Input): string[] => [
    command,
    String(input.thing),
    ...(input.rev ? ["--rev", String(input.rev)] : []),
    ...(input.because ? ["--because"] : []),
  ];

export const TOOLS: Tool[] = [
  {
    name: "stops",
    title: "What stops with a unit",
    description:
      "What goes down when a unit stops, through requires, binds-to and part-of, and what keeps running. Ask before restarting or redeploying something.",
    input: thing,
    argv: about("stops"),
  },
  {
    name: "needs",
    title: "What a unit needs",
    description:
      "What a unit goes down with: the units it requires, is bound to or is part of, all the way down.",
    input: thing,
    argv: about("needs"),
  },
  {
    name: "where",
    title: "Where a thing is declared",
    description:
      "The module in the flake's repository that declares a unit. Start here to change something.",
    input: thing,
    argv: about("where"),
  },
  {
    name: "show",
    title: "Every fact about a thing",
    description:
      "Every fact about a unit or a host, each with where it came from. Show a host to list its units.",
    input: thing,
    argv: about("show"),
  },
  {
    name: "why_red",
    title: "Why a host's checks are failing",
    description:
      "A host's failing doctor checks, grouped under the nearest unit they all need. Needs a doctor run given to the server when it started.",
    input: host,
    argv: (input) => ["why-red", String(input.host)],
  },
  {
    name: "dark",
    title: "Units nothing checks",
    description:
      "Units on a host that no doctor check is about and no note mentions: where a failure would go unseen.",
    input: host,
    argv: (input) => ["dark", String(input.host)],
  },
  {
    name: "diff",
    title: "What a switch would do",
    description:
      "What switching a NixOS host from one revision to another would restart, reload, stop, and take down with it. Both revisions need a snapshot.",
    input: change,
    argv: (input) => [
      "diff",
      String(input.from),
      ...(input.to ? ["--rev", String(input.to)] : []),
      ...(input.host ? ["--host", String(input.host)] : []),
    ],
  },
];

export function createServer({ flake, world, log }: Options): McpServer {
  const server = new McpServer({ name: "orrery", version: "0.0.1" });
  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async (input: Input) => {
        const started = Date.now();
        let said = "";
        const say = (text: string): void => {
          said += text;
        };
        let code: number;
        try {
          code = await run({
            ...world,
            argv: [...tool.argv(input), "--flake", flake],
            out: say,
            err: say,
          });
        } catch (error) {
          // Only that it failed: an error's text can quote what it read.
          code = 70;
          said = `orrery could not answer: ${error instanceof Error ? error.name : "error"}. Run 'orrery2 doctor' on the flake to see what is wrong.\n`;
        }
        // The tool and how it went. Never what was asked about.
        log("tool.called", { tool: tool.name, code, ms: Date.now() - started });
        return { content: [{ type: "text", text: said }], isError: code !== 0 };
      },
    );
  }
  return server;
}
