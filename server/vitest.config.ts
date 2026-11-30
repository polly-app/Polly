import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run on Node against the local server (src/local): no AWS account, no network.
export default defineConfig({
  resolve: {
    alias: {
      "@polly/net": fileURLToPath(new URL("../web/src/shared/net/index.ts", import.meta.url)),
      "@polly/games": fileURLToPath(new URL("../web/src/shared/net/games/index.ts", import.meta.url)),
    },
  },
  test: { include: ["test/**/*.test.ts"], testTimeout: 15_000 },
});
