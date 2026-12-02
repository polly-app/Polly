// Private Intelligence's Fill card in the overlay: drawn at the field the user tapped Control three
// times in (`companion.local.fill` from the app: thinking, draft, filling, done, error, closed).
// Its buttons go back to the app (`companion.local.fill.accept`, `.dismiss`); Tab and Esc are taken
// by the app's own key tap while the card shows, so the field keeps the keyboard.

import { createElement, useSyncExternalStore } from "react";
import type { Feature, FeatureContext } from "../features";
import { FillCard } from "./FillCard";
import "./fill.css";
import { createFillStore, type FillStore } from "./store";

let store: FillStore | null = null;
const watchers = new Set<() => void>();
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};

const fill: Feature = {
  id: "fill",
  start(ctx: FeatureContext) {
    const s = createFillStore(ctx.send);
    store = s;
    watchers.forEach((w) => w());
    const off = ctx.subscribe((msg) => s.handle(msg));
    return () => {
      off();
      store = null;
      watchers.forEach((w) => w());
    };
  },
  View() {
    const current = useSyncExternalStore(watch, () => store, () => store);
    return current ? createElement(FillCard, { store: current }) : null;
  },
};
export default fill;

// `?local=fill` in a browser: a sample draft under a pretend field. Dev only.
const params = typeof location === "undefined" ? null : new URLSearchParams(location.search);
if (params?.get("local") === "fill" && !window.webkit?.messageHandlers?.polly) {
  setTimeout(() => {
    const send = (m: Record<string, unknown>) => window.polly?.receive?.(m as never);
    const rect = { x: 380, y: 420, w: 520, h: 34 };
    send({ type: "companion.local.fill", state: "thinking", text: "", app: "Messages", rect });
    setTimeout(() => send({ type: "companion.local.fill", state: "draft", app: "Messages", rect, usedMemory: true, text: "Yes! 10am at Boulder Barn works. I'll bring the spare harness." }), 1400);
  }, 400);
}
