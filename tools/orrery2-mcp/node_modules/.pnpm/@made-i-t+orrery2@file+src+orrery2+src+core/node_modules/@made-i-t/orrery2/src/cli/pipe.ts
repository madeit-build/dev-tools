import type { EventEmitter } from "node:events";

// A reader that closes its end of a pipe (`| head`) makes the next write fail
// with EPIPE. That is the reader being done, so the program ends quietly and
// as a success. Any other error on the stream is still an error.
export function quietOnClosedPipe(
  stream: EventEmitter,
  exit: (code: number) => void,
): void {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") {
      exit(0);
      return;
    }
    throw error;
  });
}
