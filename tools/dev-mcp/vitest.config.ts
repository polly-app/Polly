import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests only: no Chrome, no network, no real stack (spec dev-mcp, design "Package layout").
export default defineConfig({
  resolve: {
    alias: {
      "@polly/net": fileURLToPath(new URL("../../web/src/shared/net/index.ts", import.meta.url)),
    },
  },
  test: { include: ["test/**/*.test.ts"] },
});
