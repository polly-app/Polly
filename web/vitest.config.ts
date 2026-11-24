import { defineConfig } from "vitest/config";

// Pure interior modules are tested in plain Node, with no DOM.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/__tests__/**/*.test.ts", "scripts/**/__tests__/**/*.test.ts"],
    // Some property tests build and flood-fill hundreds of floors; leave room on a busy machine.
    testTimeout: 20000,
    // Stylesheets are stubbed in tests, except the space kit's, which spaces load as text.
    css: { include: [/spaceKit\.css/, /kit\/boards\.css/] },
  },
});
