import { expect, test } from "vitest";
import type { Rex } from "./open.js";
import { openDeploy, placement } from "./open.js";

const ME = "block:me";

test("one pane opens to the right, a split tab opens above, and our own panes do not count", () => {
  expect(placement([ME], ME, [])).toBe("right");
  expect(placement([ME, "block:his"], ME, [])).toBe("above");
  expect(placement([ME, "block:ours"], ME, ["block:ours"])).toBe("right");
});

test("a list without the caller's own pane is the wrong tab, and an error", () => {
  expect(() => placement([], ME, [])).toThrow(/own pane/);
  expect(() => placement(["block:his"], ME, [])).toThrow(/own pane/);
});

function fakeRex(blocks: string[], live: string[] = []) {
  const opened: { side: string; target: string }[] = [];
  const closed: string[] = [];
  const rex: Rex = {
    whereAmI: () => Promise.resolve({ block: ME, window: "window:1" }),
    blocks: () => Promise.resolve([...blocks]),
    state: (block) =>
      Promise.resolve(
        live.includes(block)
          ? "running"
          : blocks.includes(block)
            ? "ended"
            : "gone",
      ),
    open: (side, target) => {
      opened.push({ side, target });
      return Promise.resolve("block:new");
    },
    close: (block) => {
      closed.push(block);
      blocks.splice(blocks.indexOf(block), 1);
      return Promise.resolve();
    },
  };
  return { rex, opened, closed };
}
const memory = (start: Record<string, string> = {}) => {
  const saved = { ...start };
  return {
    saved,
    read: () => ({ ...saved }),
    write: (panes: Record<string, string>) => {
      for (const key of Object.keys(saved)) delete saved[key];
      Object.assign(saved, panes);
    },
  };
};

test("the first time it opens a pane and remembers it", async () => {
  const { rex, opened } = fakeRex([ME]);
  const store = memory();
  expect(await openDeploy("vik", rex, store)).toEqual({
    did: "opened",
    side: "right",
    block: "block:new",
  });
  expect(opened).toEqual([{ side: "right", target: "vik" }]);
  expect(store.saved).toEqual({ "deploy vik": "block:new" });
});

test("a pane still watching that host is left alone", async () => {
  const { rex, opened, closed } = fakeRex([ME, "block:old"], ["block:old"]);
  expect(
    await openDeploy("vik", rex, memory({ "deploy vik": "block:old" })),
  ).toEqual({ did: "kept", block: "block:old", here: true });
  expect([opened, closed]).toEqual([[], []]);
});

test("a pane whose watching ended is replaced, and counts for nothing in where the new one goes", async () => {
  const { rex, opened, closed } = fakeRex([ME, "block:old"]);
  const store = memory({ "deploy vik": "block:old" });
  expect(await openDeploy("vik", rex, store)).toEqual({
    did: "opened",
    side: "right",
    block: "block:new",
  });
  expect(closed).toEqual(["block:old"]);
  expect(opened.length).toBe(1);
  expect(store.saved).toEqual({ "deploy vik": "block:new" });
});

test("a pane somebody closed is forgotten, and another host's pane is never touched", async () => {
  const { rex, closed } = fakeRex([ME, "block:box"], ["block:box"]);
  const store = memory({
    "deploy vik": "block:gone",
    "deploy box": "block:box",
  });
  expect(await openDeploy("vik", rex, store)).toEqual({
    did: "opened",
    side: "right",
    block: "block:new",
  });
  expect(closed).toEqual([]);
  expect(store.saved).toEqual({
    "deploy box": "block:box",
    "deploy vik": "block:new",
  });
});

test("a pane that is watching in another tab is left alone, and said to be elsewhere", async () => {
  const { rex, opened } = fakeRex([ME], ["block:far"]);
  expect(
    await openDeploy("vik", rex, memory({ "deploy vik": "block:far" })),
  ).toEqual({ did: "kept", block: "block:far", here: false });
  expect(opened).toEqual([]);
});
