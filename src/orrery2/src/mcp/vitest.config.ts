import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// Tests read the core's source, so they need no build of it first.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@made-i-t\/orrery2\/dist\/(.*)$/,
        replacement: resolve(__dirname, "../core/src/$1.ts"),
      },
    ],
  },
  test: { include: ["src/**/*.test.ts"] },
});
