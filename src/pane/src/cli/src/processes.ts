import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";

export interface Finished {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Never rejects: status -1 is a command that was stopped or never ran, with why in stderr. */
export function run(
  command: string,
  args: readonly string[],
  timeoutMs = 30_000,
): Promise<Finished> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error === null) return resolve({ status: 0, stdout, stderr });
        if (typeof error.code === "number")
          return resolve({ status: error.code, stdout, stderr });
        const ended = error.killed === true || error.signal != null;
        resolve({
          status: -1,
          stdout,
          stderr: ended
            ? `${command} did not finish, stopped by ${error.signal ?? "us"}`
            : `${command} could not be run: ${error.message}`,
        });
      },
    );
  });
}

/** Outlives this process, which is the point. */
export function leaveRunning(command: string, args: readonly string[]): void {
  spawn(command, args, { detached: true, stdio: "ignore" }).unref();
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
