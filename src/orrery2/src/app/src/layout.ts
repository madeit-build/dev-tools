import ELK from "elkjs/lib/elk.bundled.js";

export interface Positioned {
  id: string;
  x: number;
  y: number;
}

export const NODE_WIDTH = 232;
export const NODE_HEIGHT = 52;

const elk = new ELK();

// Layered, never force-directed. Force layout gives two pictures for one
// graph, and degenerates into a hairball well below a host's unit count.
const OPTIONS: Record<string, string> = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.layered.spacing.nodeNodeBetweenLayers": "88",
  "elk.spacing.nodeNode": "20",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
};

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// Nodes and edges are sorted before they are handed over, so the order a
// query returned them in cannot change the picture.
export async function layoutMap(
  nodes: { id: string }[],
  edges: { from: string; to: string; predicate: string }[],
): Promise<Positioned[]> {
  if (nodes.length === 0) return [];
  const ids = nodes.map((node) => node.id).sort(byText);
  const present = new Set(ids);
  const keyed = edges
    .filter((edge) => present.has(edge.from) && present.has(edge.to))
    .map((edge) => ({
      id: `${edge.from}\u0000${edge.predicate}\u0000${edge.to}`,
      sources: [edge.from],
      targets: [edge.to],
    }))
    .sort((a, b) => byText(a.id, b.id));
  const result = await elk.layout({
    id: "root",
    layoutOptions: OPTIONS,
    children: ids.map((id) => ({ id, width: NODE_WIDTH, height: NODE_HEIGHT })),
    edges: keyed,
  });
  return (result.children ?? []).map((child) => ({
    id: child.id,
    x: child.x ?? 0,
    y: child.y ?? 0,
  }));
}
