// Proactive suggestions in the overlay (M12, requirement 7): the card (To-do, Draft reply,
// Summarise), its buttons, "Don't show these", and the to-do list. Cards arrive as
// `companion.suggest` messages from the app (the backend sends them over the native socket); a
// press posts `companion.suggest.action` and the app passes it on. See `store.ts`.

import { createElement, useSyncExternalStore } from "react";
import type { Feature, FeatureContext } from "../features";
import { SuggestLayer } from "./Cards";
import "./suggest.css";
import { createSuggestStore, type SuggestStore } from "./store";

// The overlay is never focused, so the page's clipboard API is refused there: in the app the copy
// goes through the app (`companion.copy`), in a browser through the clipboard API.
const copyText = (ctx: FeatureContext) => (text: string) =>
  window.webkit?.messageHandlers?.polly ? ctx.send({ type: "companion.copy", text }) : void navigator.clipboard?.writeText(text).catch(() => undefined);

export function createSuggestFeature(make: (ctx: FeatureContext) => SuggestStore = (ctx) => createSuggestStore({ send: ctx.send, copy: copyText(ctx) })): Feature {
  // The store exists only while the feature runs. The view listens for it coming and going: it
  // is drawn before `start` runs, and nothing else would draw it again.
  let store: SuggestStore | null = null;
  const watchers = new Set<() => void>();
  const setStore = (s: SuggestStore | null) => {
    store = s;
    watchers.forEach((w) => w());
  };
  const watch = (w: () => void) => {
    watchers.add(w);
    return () => void watchers.delete(w);
  };
  return {
    id: "suggest",
    start(ctx: FeatureContext) {
      const s = make(ctx);
      setStore(s);
      const off = ctx.subscribe((msg) => s.handle(msg));
      s.start();
      return () => {
        off();
        s.dispose();
        if (store === s) setStore(null);
      };
    },
    View() {
      const current = useSyncExternalStore(watch, () => store, () => store);
      return current ? createElement(SuggestLayer, { store: current }) : null;
    },
  };
}

const suggest: Feature = createSuggestFeature();
export default suggest;

// `?suggest` in a browser: a sample card (no app, no backend). Dev only.
const params = typeof location === "undefined" ? null : new URLSearchParams(location.search);
if (params?.has("suggest") && !window.webkit?.messageHandlers?.polly) {
  const kind = params.get("suggest") || "draft_reply";
  setTimeout(() => {
    const send = (m: Record<string, unknown>) => window.polly?.receive?.(m as never);
    if (kind === "todo") send({ type: "companion.suggest", state: "card", id: "demo", kind: "todo", title: "Send the diligence files", line: "Your VP asked for the missing items by Tuesday 9:00.", text: "URGENT: Missing items for Apex final diligence", body: "Send the Apex diligence files by Tue 9:00", buttons: ["accept", "ignore"], app: "Mail" });
    else send({ type: "companion.suggest", state: "card", id: "demo", kind: "draft_reply", title: "Reply to Maya", line: "She asked for a one-hour slot this week.", text: "can you send me a 1-hour slot that works", body: "Hi Maya, Thursday 2 to 3 pm works for me. I've held it on my calendar; send an invite whenever suits.", buttons: ["apply", "copy", "ignore"], app: "Gmail" });
    send({ type: "companion.suggest", state: "todos", items: [{ id: "t1", text: "Review the Q4 pipeline" }, { id: "t2", text: "Book flights for the offsite" }] });
  }, 900);
}
