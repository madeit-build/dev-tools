import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useEffect, useState, type JSX } from "react";
import type { Id } from "@orrery/facts";
import type { FleetMap, MapNode, Strength } from "@orrery/query";
import { layoutMap, NODE_HEIGHT, NODE_WIDTH } from "./layout";
import { unitUnderKey, wordsOn } from "./health";
import type { Role } from "./roles";

interface UnitData extends Record<string, unknown> {
  node: MapNode;
  role: Role | null;
  // Something is selected and this is no part of its story.
  aside: boolean;
}

// A word on the unit, never colour alone.
const TAG: Record<Role, string | null> = {
  selected: null,
  stops: "stops with it",
  needed: "it needs this",
};

// A word and a shape, never colour alone: an undefined unit is hatched and
// says so, a module is boxed differently from a unit.
const tagged = (node: MapNode, role: Role | null): string =>
  wordsOn(node, role ? TAG[role] : null);

// What does not interrupt anything: a reload, a unit left on its old
// definition, a target started again, a unit that is only new.
const GENTLE: ReadonlySet<string> = new Set([
  "reloads",
  "keeps running on the old definition",
  "is started again, never stopped",
  "is new",
]);
function weight(change: MapNode["change"]): "none" | "stops" | "stays" {
  if (!change) return "none";
  return GENTLE.has(change.effect) ? "stays" : "stops";
}

function UnitNode({ data }: NodeProps): JSX.Element {
  const { node, role, aside } = data as UnitData;
  const classes = [
    "unit",
    `unit--${node.kind.replace(/ /g, "-")}`,
    node.defined ? "" : "unit--undefined",
    role ? `unit--${role}` : "",
    aside ? "unit--aside" : "",
    // Under the health lens: the status, and a dashed edge when the link
    // from check to unit is a guess. The words on the unit say both too.
    node.health === undefined
      ? ""
      : `unit--health-${node.health?.status ?? "unknown"}`,
    node.health?.inferred ? "unit--health-guess" : "",
    // Under the deploy lens: what the switch does to it, in three weights.
    // The words on the unit say exactly what.
    node.change === undefined ? "" : `unit--deploy-${weight(node.change)}`,
    node.change && !node.change.changed ? "unit--deploy-carried" : "",
  ];
  return (
    <div
      className={classes.filter(Boolean).join(" ")}
      title={node.id}
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
    >
      <Handle type="target" position={Position.Left} className="unit__handle" />
      <div className="unit__label">{node.label}</div>
      <div className="unit__detail">{tagged(node, role)}</div>
      <Handle
        type="source"
        position={Position.Right}
        className="unit__handle"
      />
    </div>
  );
}

// Defined once outside the component: React Flow re-registers node types when
// this object's identity changes, which would remount every node each render.
const NODE_TYPES = { unit: UnitNode };

// Solid carries a stop. Dashed does not. Dotted is sequence only.
const LINE: Record<Strength, { stroke: string; dash?: string; width: number }> =
  {
    hard: { stroke: "var(--console-text)", width: 1.5 },
    soft: { stroke: "var(--console-subtext0)", dash: "6 5", width: 1.25 },
    order: { stroke: "var(--console-overlay1)", dash: "1 5", width: 1 },
    declared: { stroke: "var(--console-overlay1)", width: 1 },
  };

export function MapCanvas(props: {
  map: FleetMap;
  roles: Map<Id, Role>;
  onSelect: (id: Id | null) => void;
}): JSX.Element {
  const { map, roles, onSelect } = props;
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);

  useEffect(() => {
    let current = true;
    void layoutMap(map.nodes, map.edges).then((positions) => {
      if (!current) return;
      const at = new Map(positions.map((position) => [position.id, position]));
      setNodes(
        map.nodes.map((node) => ({
          id: node.id,
          type: "unit",
          position: { x: at.get(node.id)?.x ?? 0, y: at.get(node.id)?.y ?? 0 },
          data: {
            node,
            role: roles.get(node.id) ?? null,
            aside: roles.size > 0 && !roles.has(node.id),
          } satisfies UnitData,
        })),
      );
      setEdges(
        map.edges.map((edge) => {
          const line = LINE[edge.strength];
          return {
            id: `${edge.from} ${edge.predicate} ${edge.to}`,
            source: edge.from,
            target: edge.to,
            label:
              edge.predicate === "requires" || edge.predicate === "declared-in"
                ? undefined
                : edge.predicate,
            style: {
              stroke: line.stroke,
              strokeWidth: line.width,
              strokeDasharray: line.dash,
              opacity:
                roles.size > 0 && !(roles.has(edge.from) && roles.has(edge.to))
                  ? 0.25
                  : 1,
            },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              color: line.stroke,
              width: 14,
              height: 14,
            },
            labelStyle: {
              fill: "var(--console-subtext0)",
              fontSize: 10,
              fontFamily: "var(--font-mono)",
            },
            labelBgStyle: { fill: "var(--console-base)" },
          };
        }),
      );
    });
    return () => {
      current = false;
    };
  }, [map, roles]);

  return (
    // React Flow lets Tab reach a unit; this lets Enter or Space pick it, so
    // the inspector is not behind a mouse.
    <div
      className="canvas__keys"
      onKeyDown={(event) => {
        const unit = unitUnderKey(event.key, event.target as HTMLElement);
        if (unit === null) return;
        event.preventDefault();
        onSelect(unit);
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        fitView
        minZoom={0.15}
        nodesDraggable={false}
        nodesConnectable={false}
        proOptions={{ hideAttribution: false }}
        onNodeClick={(_event, node) => onSelect(node.id)}
        onPaneClick={() => onSelect(null)}
      >
        <Background color="var(--console-surface1)" gap={36} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
