// Private Intelligence's ask box in the overlay: opened by the app (a rest on the notch, or a
// Control + Fn hold while the mode is on), answered by the local model through the backend.

import { createElement, useSyncExternalStore } from "react";
import type { Feature, FeatureContext } from "../features";
import { AskBox } from "./AskBox";
import "./ask.css";
import { type AskStore, createAskStore } from "./store";

export function createAskFeature(make: (ctx: FeatureContext) => AskStore = (ctx) => createAskStore({ send: ctx.send })): Feature {
  let store: AskStore | null = null;
  const watchers = new Set<() => void>();
  const setStore = (s: AskStore | null) => {
    store = s;
    watchers.forEach((w) => w());
  };
  const watch = (w: () => void) => {
    watchers.add(w);
    return () => void watchers.delete(w);
  };
  return {
    id: "ask",
    start(ctx: FeatureContext) {
      const s = make(ctx);
      setStore(s);
      const off = ctx.subscribe((msg) => s.handle(msg));
      s.start();
      return () => {
        off();
        s.close();
        if (store === s) setStore(null);
      };
    },
    View() {
      const current = useSyncExternalStore(watch, () => store, () => store);
      return current ? createElement(AskBox, { store: current }) : null;
    },
  };
}

const ask: Feature = createAskFeature();
export default ask;

// `?local=ask` in a browser: the box open (no app, no backend). Dev only.
const params = typeof location === "undefined" ? null : new URLSearchParams(location.search);
if (params?.get("local") === "ask" && !window.webkit?.messageHandlers?.polly) {
  setTimeout(() => window.polly?.receive?.({ type: "companion.local.ask.open", via: "hover" } as never), 400);
}
