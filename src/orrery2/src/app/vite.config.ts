import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const core = (path: string): string =>
  fileURLToPath(new URL(`../core/src/${path}`, import.meta.url));

export default defineConfig({
  plugins: [react()],
  // Not 3000, 5173, 8080, or any other contested default, and not the first
  // orrery's port either, so the two can run side by side.
  server: { port: 31121, strictPort: true },
  resolve: {
    alias: {
      // The core's source, not a compiled build. The map and the command line
      // then answer from the same code with no build step between them.
      "@orrery/facts": core("facts/index.ts"),
      "@orrery/query": core("query/index.ts"),
    },
  },
});
