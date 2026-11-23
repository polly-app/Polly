// The Allow / Deny card for an ask-class action (design D18). The app sends `companion.ask
// {askId, title, body}` when the backend opens an ask; the press posts `companion.approve {askId}`
// (or `companion.deny`) to `messageHandlers.polly`. Only the app can mint a grant from that post;
// nothing here, and no HTTP route, can approve. M10 owns what asks (the risk table).

import type { Feature, FeatureContext } from "../features";
import { createElement, useSyncExternalStore } from "react";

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

export function createActFeature(store: AskStore = createAskStore(), sendRef: { send?: FeatureContext["send"] } = {}): Feature {
  return {
    id: "act",
    start(ctx: FeatureContext) {
      sendRef.send = ctx.send;
      const off = ctx.subscribe((msg) => {
        if (msg.type === "companion.ask" && typeof msg.askId === "string") {
          store.add({ askId: msg.askId, title: String(msg.title ?? "Polly wants to act"), body: String(msg.body ?? "") });
        } else if (msg.type === "companion.askEnded" && typeof msg.askId === "string") {
          store.remove(msg.askId);
        }
      });
      return () => {
        off();
        sendRef.send = undefined;
      };
    },
    View() {
      const asks = useSyncExternalStore(store.subscribe, store.get);
      const ask = asks[0];
      if (!ask) return null;
      const press = (allow: boolean) => sendRef.send && answer(store, sendRef.send, ask.askId, allow);
      return createElement(
        "div",
        { className: "cp-ask pf", "data-hit": true, role: "alertdialog", "aria-label": ask.title },
        createElement("div", { className: "cp-ask-title" }, ask.title),
        createElement("div", { className: "cp-ask-body" }, ask.body),
        createElement(
          "div",
          { className: "cp-ask-buttons" },
          createElement("button", { className: "pf-btn-soft", onClick: () => press(false) }, "Deny"),
          createElement("button", { className: "pf-btn", onClick: () => press(true), autoFocus: true }, "Allow"),
        ),
      );
    },
  };
}

const act: Feature = createActFeature();
export default act;
