// `orrery2 show x | head -3` closes the pipe while there is still output to
// write. That is the reader being done, not a failure.
import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { quietOnClosedPipe } from "./pipe";

describe("a reader that stops reading", () => {
  it("ends the program quietly, as a success", () => {
    const stream = new EventEmitter();
    const exits: number[] = [];
    quietOnClosedPipe(stream, (code) => {
      exits.push(code);
    });
    stream.emit(
      "error",
      Object.assign(new Error("write EPIPE"), { code: "EPIPE" }),
    );
    expect(exits).toEqual([0]);
  });

  it("does not swallow any other error on the stream", () => {
    const stream = new EventEmitter();
    quietOnClosedPipe(stream, () => {});
    expect(() =>
      stream.emit(
        "error",
        Object.assign(new Error("disk full"), { code: "ENOSPC" }),
      ),
    ).toThrow(/disk full/);
  });
});
