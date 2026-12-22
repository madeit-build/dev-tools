export type Side = "right" | "above";
export type PaneState = "running" | "ended" | "gone";

export interface Rex {
  whereAmI(): Promise<{ block: string; window: string }>;
  blocks(window: string): Promise<string[]>;
  state(block: string): Promise<PaneState>;
  open(side: Side, target: string, beside: string): Promise<string>;
  close(block: string): Promise<void>;
}

export interface Memory {
  read(): Record<string, string>;
  write(panes: Record<string, string>): void;
}

export type Opened =
  | { did: "opened"; side: Side; block: string }
  | { did: "kept"; block: string; here: boolean };

export function placement(
  blocks: readonly string[],
  mine: string,
  ours: readonly string[],
): Side {
  if (!blocks.includes(mine)) {
    throw new Error(
      "Rex's list of panes does not hold our own pane, so it is another tab's list. Try: pane doctor",
    );
  }
  return blocks.filter((block) => !ours.includes(block)).length === 1
    ? "right"
    : "above";
}

export async function openDeploy(
  target: string,
  rex: Rex,
  memory: Memory,
): Promise<Opened> {
  const key = `deploy ${target}`;
  const { [key]: old, ...others } = memory.read();
  const me = await rex.whereAmI();
  if (old !== undefined) {
    const state = await rex.state(old);
    if (state === "running") {
      const here = (await rex.blocks(me.window)).includes(old);
      return { did: "kept", block: old, here };
    }
    if (state === "ended") await rex.close(old);
  }
  const side = placement(
    await rex.blocks(me.window),
    me.block,
    Object.values(others),
  );
  const block = await rex.open(side, target, me.block);
  memory.write({ ...others, [key]: block });
  return { did: "opened", side, block };
}
