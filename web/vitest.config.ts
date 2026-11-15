import { defineConfig } from "vitest/config";

// Pure interior modules are tested in plain Node, with no DOM.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/__tests__/**/*.test.ts"],
  },
});
