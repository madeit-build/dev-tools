import type { PaneState, Rex, Side } from "./open.js";
import { type Finished, run } from "./processes.js";

export interface Self {
  readonly node: string;
  readonly script: string;
  readonly path: string;
}

/** `rex wait` exits with the pane's own status, so the status alone cannot say "still running" or "no such pane". */
export function paneState({ stdout, stderr }: Finished): PaneState {
  if (stdout.includes('"exit_code"')) return "ended";
  if (stderr.includes("timed out")) return "running";
  if (stderr.includes("not found")) return "gone";
  throw new Error(
    `Rex could not say whether our pane is still running: ${stderr.trim()}`,
  );
}

export function watchArguments(
  side: Side,
  target: string,
  beside: string,
  self: Self,
): string[] {
  return [
    "split",
    "--block",
    beside,
    "--split",
    side,
    "--focus=false",
    "--keep-open",
    // No login shell in between: the pane needs only node, ssh and rex, and this shell already found them.
    "--label",
    `deploy ${target}`,
    "--shell",
    "none",
    "--env",
    `PATH=${self.path}`,
    "--json",
    "--",
    self.node,
    self.script,
    "watch",
    "deploy",
    target,
    "--then-close",
  ];
}

async function rexJson(
  args: readonly string[],
): Promise<Record<string, unknown>> {
  const { status, stdout, stderr } = await run("rex", args);
  if (status !== 0)
    throw new Error(
      `rex ${args.slice(0, 2).join(" ")} failed: ${stderr.trim()}`,
    );
  return JSON.parse(stdout) as Record<string, unknown>;
}

export function closeLaterArguments(block: string, seconds: number): string[] {
  return [
    "-c",
    'sleep "$1"; exec rex block close "$2"',
    "close-later",
    String(seconds),
    block,
  ];
}

async function closePane(block: string): Promise<void> {
  const { status, stderr } = await run("rex", ["block", "close", block]);
  if (status !== 0)
    throw new Error(`Rex did not close our pane: ${stderr.trim()}`);
}

export function rexCommand(self: Self): Rex {
  return {
    whereAmI: async () => {
      if (process.env.REX_BLOCK === undefined)
        throw new Error(
          "this shell is not in a Rex pane. Try: pane watch deploy <host>",
        );
      const { block_id: block, window_id: window } = await rexJson([
        "whoami",
        "--json",
      ]);
      if (typeof block !== "string" || typeof window !== "string")
        throw new Error("Rex did not say which pane this is. Try: pane doctor");
      return { block, window };
    },
    blocks: async (window) => {
      const { blocks } = await rexJson([
        "block",
        "ls",
        "--window",
        window,
        "--json",
      ]);
      return (blocks as { block_id: string }[]).map((block) => block.block_id);
    },
    state: async (block) =>
      paneState(await run("rex", ["wait", block, "--for", "1s", "--json"])),
    open: async (side, target, beside) => {
      const { block_ids: ids } = await rexJson(
        watchArguments(side, target, beside, self),
      );
      const block = (ids as string[] | undefined)?.[0];
      if (block === undefined)
        throw new Error(
          "Rex opened a pane and did not say which. Try: rex block ls",
        );
      return block;
    },
    close: closePane,
  };
}
