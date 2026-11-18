import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Each surface is its own HTML entry, loaded by a separate WKWebView in the app.
// Relative base so the build works when served from the app's polly:// scheme.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { port: 5173, strictPort: true },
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
        // The phone paddle (game floor): opened in a phone browser from the Worker, never in the app.
        paddle: "paddle.html",
      },
    },
  },
});
