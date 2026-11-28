// The Allow / Deny card for an ask-class action (design D18). The app sends `companion.ask
// {askId, title, body}` when the backend opens an ask; the press posts `companion.approve {askId}`
// (or `companion.deny`) to `messageHandlers.polly`. Only the app can mint a grant from that post;
// nothing here, and no HTTP route, can approve. M10 owns what asks (the risk table, `risk.py`), and
// adds the run line: the step, Stop (also Esc), what changed, Undo (see `store.ts`).

import type { Feature, FeatureContext } from "../features";
import { createElement, Fragment, useSyncExternalStore } from "react";
import "./act.css";
import { createRunStore, type RunStore } from "./store";

export type Ask = { askId: string; title: string; body: string };

export function createAskStore() {
  let asks: readonly Ask[] = [];
  const listeners = new Set<() => void>();
  const set = (next: readonly Ask[]) => {
    asks = next;
    listeners.forEach((l) => l());
  };
  return {
    get: () => asks,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    add(ask: Ask) {
      if (!asks.some((a) => a.askId === ask.askId)) set([...asks, ask]);
    },
    remove: (askId: string) => set(asks.filter((a) => a.askId !== askId)),
  };
}

export type AskStore = ReturnType<typeof createAskStore>;

/** Allow or Deny was pressed: tell the app, then drop the card. */
export function answer(store: AskStore, send: FeatureContext["send"], askId: string, allow: boolean): void {
  send({ type: allow ? "companion.approve" : "companion.deny", askId });
  store.remove(askId);
}

export function createActFeature(
  store: AskStore = createAskStore(),
  sendRef: { send?: FeatureContext["send"] } = {},
  runs: RunStore = createRunStore(),
): Feature {
  return {
    id: "act",
    start(ctx: FeatureContext) {
      sendRef.send = ctx.send;
      const stop = () => {
        if (!runs.get().running) return;
        runs.stopNow();
        ctx.send({ type: "companion.act.stop" });
      };
      const onKey = (e: KeyboardEvent) => e.key === "Escape" && stop();
      const win = typeof window !== "undefined" && typeof window.addEventListener === "function" ? window : undefined;
      win?.addEventListener("keydown", onKey);
      const off = ctx.subscribe((msg) => {
        runs.handle(msg);
        if (msg.type === "companion.ask" && typeof msg.askId === "string") {
          store.add({ askId: msg.askId, title: String(msg.title ?? "Polly wants to act"), body: String(msg.body ?? "") });
        } else if (msg.type === "companion.askEnded" && typeof msg.askId === "string") {
          store.remove(msg.askId);
        }
      });
      return () => {
        off();
        win?.removeEventListener("keydown", onKey);
        runs.dispose();
        sendRef.send = undefined;
      };
    },
    View() {
      const asks = useSyncExternalStore(store.subscribe, store.get, store.get);
      const run = useSyncExternalStore(runs.subscribe, runs.get, runs.get);
      const ask = asks[0];
      const press = (allow: boolean) => ask && sendRef.send && answer(store, sendRef.send, ask.askId, allow);
      const stop = () => {
        runs.stopNow();
        sendRef.send?.({ type: "companion.act.stop" });
      };
      const undo = () => sendRef.send?.({ type: "companion.act.undo" });
      const line = run.running ? `${run.text} (${run.count} of 60)` : run.stopped ? run.text : run.done;
      return createElement(
        Fragment,
        null,
        ask &&
          createElement(
            "div",
            { className: "cp-ask", "data-hit": true, role: "alertdialog", "aria-label": ask.title, key: ask.askId },
            createElement("div", { className: "cp-ask-top" }, createElement("span", { className: "cp-alert", "aria-hidden": true }), createElement("span", { className: "cp-ask-kind" }, "Polly asks first")),
            createElement("div", { className: "cp-ask-title" }, ask.title),
            createElement("div", { className: "cp-ask-body" }, ask.body),
            createElement("div", { className: "cp-ask-once" }, "Polly does this once. Deny does nothing."),
            createElement(
              "div",
              { className: "cp-ask-buttons" },
              createElement("button", { className: "cp-sg-btn", onClick: () => press(false) }, "Deny"),
              createElement("button", { className: "cp-sg-btn is-primary", onClick: () => press(true), autoFocus: true }, "Allow once"),
            ),
          ),
        (line || run.notice) &&
          createElement(
            "div",
            { className: `cp-act${run.running ? " is-running" : ""}`, "data-hit": true, role: "status" },
            run.notice && createElement("div", { className: "cp-act-notice" }, run.notice),
            line && createElement("div", { className: "cp-act-line" }, run.running && createElement("i", { className: "cp-act-spin", "aria-hidden": true }), createElement("span", null, line)),
            createElement(
              "div",
              { className: "cp-act-buttons" },
              run.undo && createElement("button", { className: "cp-sg-btn", onClick: undo }, "Undo"),
              run.running && createElement("button", { className: "cp-sg-btn is-stop", onClick: stop }, "Stop", createElement("kbd", null, "esc")),
            ),
          ),
      );
    },
  };
}
const act: Feature = createActFeature();
export default act;

// `?ask` in a browser: the Allow card and a run line (no app, no backend). Dev only.
const params = typeof location === "undefined" ? null : new URLSearchParams(location.search);
if (params?.has("ask") && !window.webkit?.messageHandlers?.polly) {
  setTimeout(() => {
    const send = (m: Record<string, unknown>) => window.polly?.receive?.(m as never);
    send({ type: "companion.ask", askId: "demo", title: "Send the email to Maya?", body: "Polly wants to press Send in Gmail. This can't be undone." });
    send({ type: "companion.act", state: "running", text: "Typing the reply in Gmail", count: 4 });
  }, 900);
}
