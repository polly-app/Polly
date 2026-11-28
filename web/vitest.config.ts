import { defineConfig } from "vitest/config";

// Pure interior modules are tested in plain Node, with no DOM.
export default defineConfig({
  // The lesson kit is bundled by a Vite plugin (vite.config.ts); tests get an empty stand-in.
  resolve: { alias: { "virtual:lesson-kit": decodeURIComponent(new URL("./src/overlay/explain/kit/testStub.ts", import.meta.url).pathname) } },
  test: {
    environment: "node",
    include: ["src/**/__tests__/**/*.test.ts", "scripts/**/__tests__/**/*.test.ts"],
    // Some property tests build and flood-fill hundreds of floors; leave room on a busy machine.
    testTimeout: 20000,
    // Stylesheets are stubbed in tests, except the space kit's, which spaces load as text.
    css: { include: [/spaceKit\.css/, /kit\/boards\.css/] },
  },
});
