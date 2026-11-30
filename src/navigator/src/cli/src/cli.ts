import { readFile } from "node:fs/promises";
import {
  joinGraphAndSnapshot,
  parseGraphSlice,
  parseSnapshot,
  renderReport,
} from "@made-i-t/navigator-core";
import { log } from "./log";

interface Args {
  command: string;
  graphPath: string | null;
  snapshotPath: string | null;
  json: boolean;
}

export function parseArgs(argv: string[]): Args {
  const flag = (name: string): string | null => {
    const at = argv.indexOf(`--${name}`);
    return at >= 0 ? (argv[at + 1] ?? null) : null;
  };
  return {
    command: argv.find((a) => !a.startsWith("--")) ?? "",
    graphPath: flag("graph"),
    snapshotPath: flag("snapshot"),
    json: argv.includes("--json"),
  };
}

const USAGE =
  "usage: navigator report --graph <graph.json> --snapshot <snapshot.json> [--json]\n";

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  if (args.command !== "report" || !args.graphPath || !args.snapshotPath) {
    process.stderr.write(USAGE);
    return 2;
  }

  const graph = parseGraphSlice(
    JSON.parse(await readFile(args.graphPath, "utf8")),
  );
  const snapshot = parseSnapshot(
    JSON.parse(await readFile(args.snapshotPath, "utf8")),
  );
  log("snapshot.loaded", {
    host: snapshot.host,
    units: snapshot.units.length,
    capturedAt: snapshot.capturedAt,
  });

  const view = joinGraphAndSnapshot(graph, snapshot);
  log("join.done", {
    host: view.host,
    services: view.services.length,
    findings: view.findings.length,
    drift: view.findings.filter((f) => f.severity === "drift").length,
  });

  process.stdout.write(
    args.json ? JSON.stringify(view, null, 2) + "\n" : renderReport(view),
  );
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((err: unknown) => {
      process.stderr.write(
        `navigator: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      process.exit(1);
    });
}
