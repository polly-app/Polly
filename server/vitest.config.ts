import { fileURLToPath } from "node:url";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside workerd (Miniflare), fully local: no Cloudflare account, no network.
export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
  resolve: { alias: { "@polly/net": fileURLToPath(new URL("../web/src/shared/net/index.ts", import.meta.url)) } },
  test: { include: ["test/**/*.test.ts"] },
});
