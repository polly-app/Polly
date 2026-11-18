import { fileURLToPath } from "node:url";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside workerd (Miniflare), fully local: no Cloudflare account, no network.
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Fake LiveKit keys for the token tests (voice-and-boardroom); nothing calls LiveKit.
      miniflare: { bindings: { LIVEKIT_URL: "wss://polly-test.livekit.invalid", LIVEKIT_API_KEY: "APItestkey", LIVEKIT_API_SECRET: "test-secret-that-is-long-enough-for-hs256" } },
    }),
  ],
  resolve: {
    alias: {
      "@polly/net": fileURLToPath(new URL("../web/src/shared/net/index.ts", import.meta.url)),
      "@polly/games": fileURLToPath(new URL("../web/src/shared/net/games/index.ts", import.meta.url)),
    },
  },
  test: { include: ["test/**/*.test.ts"] },
});
