"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.quietOnClosedPipe = quietOnClosedPipe;
// A reader that closes its end of a pipe (`| head`) makes the next write fail
// with EPIPE. That is the reader being done, so the program ends quietly and
// as a success. Any other error on the stream is still an error.
function quietOnClosedPipe(stream, exit) {
    stream.on("error", (error) => {
        if (error.code === "EPIPE") {
            exit(0);
            return;
        }
        throw error;
    });
}
//# sourceMappingURL=pipe.js.map