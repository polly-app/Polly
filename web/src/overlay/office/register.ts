// Work handed to the office from the notch (see ../features.ts): the cards that follow it. The
// backend's `companion.office` events arrive through the app (the native socket); Open posts
// `companion.office.open`, and the app shows that chat in the office. See `store.ts`.

import { createElement, useSyncExternalStore } from "react";
import type { Feature, FeatureContext } from "../features";
import { OfficeCards } from "./Cards";
import "./office.css";
import { createOfficeStore, type OfficeStore } from "./store";

export function createOfficeFeature(make: (ctx: FeatureContext) => OfficeStore = (ctx) => createOfficeStore({ send: ctx.send })): Feature {
  // Like the suggestion cards: the view is drawn before `start`, so it listens for the store.
  let store: OfficeStore | null = null;
  const watchers = new Set<() => void>();
  const setStore = (s: OfficeStore | null) => {
    store = s;
    watchers.forEach((w) => w());
  };
  const watch = (w: () => void) => {
    watchers.add(w);
    return () => void watchers.delete(w);
  };
  return {
    id: "office",
    start(ctx: FeatureContext) {
      const s = make(ctx);
      setStore(s);
      const off = ctx.subscribe((msg) => s.handle(msg));
      return () => {
        off();
        s.dispose();
        if (store === s) setStore(null);
      };
    },
    View() {
      const current = useSyncExternalStore(watch, () => store, () => store);
      return current ? createElement(OfficeCards, { store: current }) : null;
    },
  };
}

const office: Feature = createOfficeFeature();
export default office;

// `?office` in a browser: a bug report going from the Chief to Rhea and back (no app, no
// backend). `?office=done` shows the end. Dev only.
const params = typeof location === "undefined" ? null : new URLSearchParams(location.search);
if (params?.has("office") && !window.webkit?.messageHandlers?.polly) {
  const base = { id: "demo", kind: "bug", label: "Bug report", title: "Checkout button does nothing", to: { kind: "chief", id: "chief", name: "Chief of Staff" }, reply: "", error: "", pictures: 1, app: "Google Chrome" };
  const rhea = { id: "agent-rhea", name: "Rhea", state: "working", line: "Starting", result: "" };
  const steps: Record<string, unknown>[] = [
    { ...base, state: "working", line: "Reading it", people: [] },
    { ...base, state: "working", line: "Checking who's free", people: [] },
    { ...base, state: "working", line: "Briefed Rhea", people: [rhea] },
    { ...base, state: "assigned", line: "Rhea is on it", reply: "Rhea is on it, with the screenshot, and will fix the checkout button on staging.", people: [{ ...rhea, line: "Reading checkout/Pay.tsx" }] },
    { ...base, state: "assigned", line: "Rhea is on it", reply: "Rhea is on it, with the screenshot, and will fix the checkout button on staging.", people: [{ ...rhea, line: "Running the checkout tests" }] },
    { ...base, state: "done", line: "Rhea finished", reply: "Rhea is on it, with the screenshot, and will fix the checkout button on staging.", people: [{ ...rhea, state: "done", line: "Finished", result: "Fixed. The Pay button's click handler was attached to a hidden duplicate after the cart refresh. I moved it to the visible button and added a test; it's on staging now." }] },
  ];
  const send = (m: Record<string, unknown>) => window.polly?.receive?.(m as never);
  const only = params.get("office") === "done";
  (only ? steps.slice(-1) : steps).forEach((h, i) => setTimeout(() => send({ type: "companion.office", state: "handoff", handoff: h }), 700 + i * 1600));
}
