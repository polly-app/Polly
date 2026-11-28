// The lesson feature (see ../features.ts): a window over the screen where Polly's brain teaches with a
// drawing (3D, 2D or both) and steps Polly narrates. Messages come from the Live socket through
// bus.ts (`companion.explain.*`). Esc closes it (a key in a browser, `companion.explain.esc` or a
// cancelled turn from the app). The overlay window never takes focus, so the page hears no key in
// the real app: while a lesson is open the page sends `companion.explain.watch`, the app listens for
// Esc globally and answers `companion.explain.esc`, and `companion.explain.unwatch` ends it. Nothing
// is mounted while no lesson is open.

import { createElement } from "react";
import type { Feature, FeatureContext } from "../features";
import { onExplainMessage } from "./bus";
import { ExplainLayer } from "./ExplainLayer";
import { createExplainStore, type ExplainStore } from "./store";

// The overlay is never focused, so the page's clipboard API is refused there: in the app the copy
// goes through the app (`companion.copy`), in a browser through the clipboard API.
let copy: (text: string) => void = (text) => void navigator.clipboard?.writeText(text).catch(() => undefined);

export function createExplainFeature(store: ExplainStore): Feature {
  return {
    id: "explain",
    start(ctx: FeatureContext) {
      if (window.webkit?.messageHandlers?.polly) copy = (text) => ctx.send({ type: "companion.copy", text });
      const offBus = onExplainMessage((m) => store.handle(m));
      const offApp = ctx.subscribe((m) => {
        if (m.type === "companion.explain.esc" || m.type === "companion.stopAll" || (m.type === "companion.ptt" && m.action === "cancel")) store.close();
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
    View: () => createElement(ExplainLayer, { store, copy: (text: string) => copy(text) }),
  };
}

export const store = createExplainStore();
const explain: Feature = createExplainFeature(store);
// Dev only: the console can hand the window a lesson (`__lessonStore.handle({type: "companion.explain.show", …})`).
if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { __lessonStore?: typeof store }).__lessonStore = store;

// `?lesson=<name>` in a browser: plays a sample lesson (no backend, no key).
const params = typeof location === "undefined" ? null : new URLSearchParams(location.search);
if (params?.has("lesson") && !window.webkit?.messageHandlers?.polly) {
  // After the page has mounted (StrictMode starts and stops features once, which closes a window).
  setTimeout(() => void import("./samples").then((d) => d.playSample(store, params.get("lesson") || "lift", { full: params.has("full"), step: Number(params.get("step")) || undefined, speak: params.has("speak") })), 800);
}

export default explain;
