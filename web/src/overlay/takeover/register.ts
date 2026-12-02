// The takeover frame and Polly's cursor (see store.ts and Takeover.tsx).

import { createElement, useSyncExternalStore } from "react";
import type { Feature, FeatureContext } from "../features";
import { createTakeoverStore, type TakeoverStore } from "./store";
import { Takeover } from "./Takeover";
import "./takeover.css";

let store: TakeoverStore | null = null;
const watchers = new Set<() => void>();
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};

const takeover: Feature = {
  id: "takeover",
  start(ctx: FeatureContext) {
    const s = createTakeoverStore(ctx.send);
    store = s;
    watchers.forEach((w) => w());
    const off = ctx.subscribe((msg) => s.handle(msg));
    return () => {
      off();
      s.dispose();
      store = null;
      watchers.forEach((w) => w());
    };
  },
  View() {
    const current = useSyncExternalStore(watch, () => store, () => store);
    return current ? createElement(Takeover, { store: current }) : null;
  },
};
export default takeover;

// `?local=takeover` in a browser: the frame and the cursor following the mouse. Dev only.
const params = typeof location === "undefined" ? null : new URLSearchParams(location.search);
if (params?.get("local") === "takeover" && !window.webkit?.messageHandlers?.polly) {
  setTimeout(() => {
    const send = (m: Record<string, unknown>) => window.polly?.receive?.(m as never);
    send({ type: "companion.takeover.preview", label: "Filling the application in Chrome" });
    addEventListener("mousemove", (e) => send({ type: "companion.pointer", x: e.clientX, y: e.clientY }));
    send({ type: "companion.pointer", x: innerWidth * 0.45, y: innerHeight * 0.5 });
  }, 400);
}
