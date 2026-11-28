import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Vitest reads no Metro/Babel config, so mirror the "@/*" path mapping from tsconfig. */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    setupFiles: ["tests/setup-assets.ts"],
    environment: "node",
  },
});
