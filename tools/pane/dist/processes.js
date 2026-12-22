import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
/** Never rejects: status -1 is a command that was stopped or never ran, with why in stderr. */
export function run(command, args, timeoutMs = 30_000) {
    return new Promise((resolve) => {
        execFile(command, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
            if (error === null)
                return resolve({ status: 0, stdout, stderr });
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
        });
    });
}
/** Outlives this process, which is the point. */
export function leaveRunning(command, args) {
    spawn(command, args, { detached: true, stdio: "ignore" }).unref();
}
export async function* lines(command, args) {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "inherit"] });
    // Without a listener a missing command is an uncaught exception; here it is a stream with no lines.
    child.on("error", (error) => process.stderr.write(`pane: ${command} could not be run: ${error.message}\n`));
    try {
        yield* createInterface({ input: child.stdout, crlfDelay: Infinity });
    }
    finally {
        child.kill();
    }
}
//# sourceMappingURL=processes.js.map