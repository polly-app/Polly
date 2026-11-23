// The explainer feature (see ../features.ts): a card over the screen that builds while it streams.
// Messages come from the Live socket through bus.ts (`companion.explain.*`). Esc closes it (a key in
// a browser, `companion.explain.esc` or a cancelled turn from the app). The overlay window never
// takes focus, so the page hears no key in the real app: while a card is open the page sends
// `companion.explain.watch`, the app listens for Esc globally and answers `companion.explain.esc`,
// and `companion.explain.unwatch` ends it. Nothing is mounted, loaded or running while no card is
// open: the card's view returns null, and Three.js loads on first use.

import { createElement } from "react";
import type { Feature, FeatureContext } from "../features";
import { onExplainMessage } from "./bus";
import { ExplainLayer } from "./ExplainLayer";
import { createExplainStore, type ExplainStore } from "./store";

export function createExplainFeature(store: ExplainStore): Feature {
  return {
    id: "explain",
    start(ctx: FeatureContext) {
      const offBus = onExplainMessage((m) => store.handle(m));
      const offApp = ctx.subscribe((m) => {
        if (m.type === "companion.explain.esc" || (m.type === "companion.ptt" && m.action === "cancel")) store.close();
      });
      let watching = false;
      const offStore = store.subscribe(() => {
        const open = store.get().open;
        if (open === watching) return;
        watching = open;
        ctx.send({ type: open ? "companion.explain.watch" : "companion.explain.unwatch" });
      });
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape" && store.get().open) store.close();
      };
      addEventListener("keydown", onKey);
      return () => {
        offBus();
        offApp();
        offStore();
        if (watching) ctx.send({ type: "companion.explain.unwatch" });
        removeEventListener("keydown", onKey);
        store.dispose();
      };
    },
    View: () => createElement(ExplainLayer, { store }),
  };
}

export const store = createExplainStore();
const explain: Feature = createExplainFeature(store);

// `?explain=f35` (or pi, chart, flow) in a browser: plays a canned scene (no backend, no key).
const params = typeof location === "undefined" ? null : new URLSearchParams(location.search);
if (params?.has("explain") && !window.webkit?.messageHandlers?.polly) {
  // After the page has mounted (StrictMode starts and stops features once, which closes a card).
  setTimeout(() => void import("./demo").then((d) => d.playExplainDemo(store, params.get("explain") || "f35", { retry: params.has("retry"), gap: Number(params.get("gap")) || undefined, step: Number(params.get("step")) || undefined })), 800);
}

export default explain;
