// The Fill card's state (Private Intelligence), from the app's `companion.local.fill` messages, and
// where the card goes on the display. Pure, so it is tested without a page.

import type { BridgeMessage } from "../../shared/bridge";

export type FillState = "hidden" | "thinking" | "draft" | "filling" | "done" | "error";
export type Rect = { x: number; y: number; w: number; h: number };
export type FillView = { state: FillState; text: string; app: string; rect: Rect | null; caret: Rect | null; usedMemory: boolean };

const HIDDEN: FillView = { state: "hidden", text: "", app: "", rect: null, caret: null, usedMemory: false };

export function createFillStore(send: (m: BridgeMessage) => void) {
  let view: FillView = HIDDEN;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const set = (next: FillView) => {
    view = next;
    listeners.forEach((l) => l());
  };
  const later = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => set(HIDDEN), ms);
  };
  function handle(msg: BridgeMessage) {
    if (msg.type === "companion.stopAll") return set(HIDDEN);
    if (msg.type !== "companion.local.fill") return;
    const state = String(msg.state ?? "") as FillState | "closed";
    clearTimeout(timer);
    if (state === "closed") return set(HIDDEN);
    const r = msg.rect as Partial<Rect> | undefined;
    const rect = r && [r.x, r.y, r.w, r.h].every((v) => Number.isFinite(v)) ? (r as Rect) : view.rect;
    const k = msg.caret as Partial<Rect> | undefined;
    const caret = k && [k.x, k.y, k.w, k.h].every((v) => Number.isFinite(v)) ? (k as Rect) : view.caret;
    set({ state, text: String(msg.text ?? ""), app: String(msg.app ?? view.app), rect, caret, usedMemory: msg.usedMemory === true || (state !== "draft" && view.usedMemory) });
    if (state === "done") later(1100);
    else if (state === "error") later(3800);
  }
  return {
    get: () => view,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    handle,
    accept: () => send({ type: "companion.local.fill.accept" }),
    dismiss: () => {
      send({ type: "companion.local.fill.dismiss" });
      set(HIDDEN);
    },
  };
}
export type FillStore = ReturnType<typeof createFillStore>;

/** Where the card goes: under the field, or above it when there is no room, inside the display. */
export function place(rect: Rect | null, card: { w: number; h: number }, view: { w: number; h: number }): { left: number; top: number; above: boolean } {
  const margin = 12;
  if (!rect) return { left: Math.max(margin, (view.w - card.w) / 2), top: 52, above: false };
  const left = Math.min(Math.max(margin, rect.x), Math.max(margin, view.w - card.w - margin));
  const below = rect.y + rect.h + 8;
  if (below + card.h <= view.h - margin) return { left, top: below, above: false };
  return { left, top: Math.max(margin, rect.y - card.h - 8), above: true };
}
