import { describe, expect, it } from "vitest";
import { layoutMap } from "./layout";

const node = (id: string) => ({ id });
const edge = (from: string, to: string) => ({
  from,
  to,
  predicate: "requires",
});

describe("layoutMap", () => {
  it("gives every node a finite position", async () => {
    const out = await layoutMap([node("a"), node("b")], [edge("a", "b")]);
    expect(out.map((p) => p.id).sort()).toEqual(["a", "b"]);
    for (const p of out)
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  });

  it("lays the same picture out the same way twice, whatever order it was handed in", async () => {
    const nodes = [node("a"), node("b"), node("c")];
    const edges = [edge("a", "b"), edge("b", "c")];
    const first = await layoutMap(nodes, edges);
    expect(await layoutMap(nodes, edges)).toEqual(first);
    expect(await layoutMap([...nodes].reverse(), [...edges].reverse())).toEqual(
      first,
    );
  });

  it("ignores an edge to something that is not drawn, and lays out nothing as nothing", async () => {
    expect(await layoutMap([], [])).toEqual([]);
    expect((await layoutMap([node("a")], [edge("a", "gone")])).length).toBe(1);
  });
});
