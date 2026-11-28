import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** `virtual:lesson-kit`: the lesson kit (src/overlay/explain/kit) with three.js, bundled into one
 *  script and handed over as text. A lesson's sandboxed frame carries it inline (it has no network). */
function lessonKit(): Plugin {
  const id = "virtual:lesson-kit";
  const entry = decodeURIComponent(new URL("./src/overlay/explain/kit/index.ts", import.meta.url).pathname);
  const kitDir = decodeURIComponent(new URL("./src/overlay/explain/kit/", import.meta.url).pathname);
  return {
    name: "lesson-kit",
    resolveId: (source) => (source === id ? "\0" + id : undefined),
    async load(resolved) {
      if (resolved !== "\0" + id) return;
      const { build } = await import("vite");
      const out = await build({
        configFile: false,
        logLevel: "silent",
        build: {
          write: false,
          minify: true,
          emptyOutDir: false,
          lib: { entry, formats: ["iife"], name: "PollyLessonKit", fileName: () => "kit.js" },
          rollupOptions: { output: { inlineDynamicImports: true } },
        },
      });
      const result = Array.isArray(out) ? out[0] : out;
      const chunk = "output" in result ? result.output.find((o) => o.type === "chunk") : undefined;
      if (!chunk || chunk.type !== "chunk") throw new Error("lesson-kit: the kit did not build");
      for (const name of ["index.ts", "core.ts", "layout.ts", "palette.ts", "plot.ts", "style.ts", "three3d.ts"]) this.addWatchFile(kitDir + name);
      return `export default ${JSON.stringify(chunk.code)};`;
    },
  };
}

// Each surface is its own HTML entry, loaded by a separate WKWebView in the app.
// Relative base so the build works when served from the app's polly:// scheme.
export default defineConfig({
  base: "./",
  plugins: [react(), lessonKit()],
  server: {
    port: 5173,
    strictPort: true,
    // The team board's page is the backend's (teams/board.html); the demo shows the same file.
    fs: { allow: [".", "../backend/src/polly_backend/teams/board.html"] },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Bundles load from disk inside the app, so large chunks (three.js) are fine.
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        office: "office.html",
        overlay: "overlay.html",
        canvas: "canvas.html",
        // The phone pad (game-room-server): opened in a phone browser from the Worker, never in the app.
        pad: "pad.html",
      },
    },
  },
});
