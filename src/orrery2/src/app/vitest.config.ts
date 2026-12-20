import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const core = (path: string): string =>
  fileURLToPath(new URL(`../core/src/${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@orrery/facts": core("facts/index.ts"),
      "@orrery/query": core("query/index.ts"),
    },
  },
});
