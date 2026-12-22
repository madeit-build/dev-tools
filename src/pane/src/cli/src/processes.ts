import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";

export interface Finished {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export function run(
  command: string,
  args: readonly string[],
): Promise<Finished> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: 30_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error === null) return resolve({ status: 0, stdout, stderr });
        if (typeof error.code === "number")
          return resolve({ status: error.code, stdout, stderr });
        reject(
          new Error(
            error.killed
              ? `${command} did not answer in 30 s`
              : `${command} could not be run: ${error.message}`,
          ),
        );
      },
    );
  });
}

export async function* lines(
  command: string,
  args: readonly string[],
): AsyncGenerator<string> {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "inherit"] });
  // Without a listener a missing command is an uncaught exception; here it is a stream with no lines.
  child.on("error", (error) =>
    process.stderr.write(
      `pane: ${command} could not be run: ${error.message}\n`,
    ),
  );
  try {
    yield* createInterface({ input: child.stdout, crlfDelay: Infinity });
  } finally {
    child.kill();
  }
}
