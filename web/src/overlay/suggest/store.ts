// What the page shows of a proactive suggestion (requirement 7.5, 7.8): one card at a time, its
// buttons, the note after Apply, and the to-do list. The backend sends `companion.suggest` events
// through the app (`state: card | applied | refused | todos`); a press posts
// `companion.suggest.action {id, action}` and the app passes it on. Nothing here decides anything:
// the gate, the limits, Apply's field check and the mutes are all on the backend.

import type { BridgeMessage } from "../../shared/bridge";

export type Button = "accept" | "apply" | "copy" | "ignore";
export type Card = { id: string; kind: string; title: string; line: string; text: string; body: string; buttons: Button[]; app: string };
export type Todo = { id: string; text: string };
export type View = { card: Card | null; applying: boolean; note: string; todos: Todo[]; panel: boolean };

export const EMPTY: View = { card: null, applying: false, note: "", todos: [], panel: false };
/** A card the user does not answer goes away after this, and counts as nothing (not an Ignore). */
export const CARD_MS = 30_000;
const NOTE_MS = 7_000;
const BUTTONS: readonly Button[] = ["accept", "apply", "copy", "ignore"];
const cut = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

/** The card as the page will show it, or null when the message is not a usable card. */
export function readCard(m: BridgeMessage): Card | null {
  const buttons = Array.isArray(m.buttons) ? (m.buttons.filter((b) => BUTTONS.includes(b as Button)) as Button[]) : [];
  const id = cut(m.id, 40);
  if (!id || !buttons.length) return null;
  return { id, kind: cut(m.kind, 20), title: cut(m.title, 60), line: cut(m.line, 140), text: cut(m.text, 200), body: cut(m.body, 1600), buttons, app: cut(m.app, 60) };
}

export type SuggestDeps = {
  send(msg: BridgeMessage): void;
  copy(text: string): void;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
};

export function createSuggestStore({ send, copy, setTimer = setTimeout, clearTimer = clearTimeout }: SuggestDeps) {
  let view: View = EMPTY;
  let cardTimer: ReturnType<typeof setTimeout> | undefined;
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const set = (next: Partial<View>) => {
    view = { ...view, ...next };
    listeners.forEach((l) => l());
  };
  const note = (text: string) => {
    if (noteTimer) clearTimer(noteTimer);
    set({ note: text });
    noteTimer = setTimer(() => set({ note: "" }), NOTE_MS);
  };
  const act = (action: string, extra: Record<string, unknown> = {}) => send({ type: "companion.suggest.action", action, ...extra });
  const drop = () => {
    if (cardTimer) clearTimer(cardTimer);
    cardTimer = undefined;
    set({ card: null, applying: false });
  };

  return {
    get: () => view,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    /** Asks for the to-do list (when the overlay starts). */
    start: () => act("todos"),
    handle(m: BridgeMessage): void {
      if (m.type !== "companion.suggest") return;
      if (m.state === "card") {
        const card = readCard(m);
        if (!card) return;
        if (cardTimer) clearTimer(cardTimer);
        set({ card, applying: false, note: "" });
        cardTimer = setTimer(() => {
          if (view.card?.id === card.id && !view.applying) {
            act("expire", { id: card.id });
            drop();
          }
        }, CARD_MS);
      } else if (m.state === "applied") {
        drop();
        note("Filled. Nothing was sent.");
      } else if (m.state === "refused") {
        drop();
        note(cut(m.text, 200) || "Polly did not fill the field.");
      } else if (m.state === "todos" && Array.isArray(m.items)) {
        set({ todos: m.items.flatMap((t: { id?: unknown; text?: unknown }) => (typeof t?.id === "string" && typeof t.text === "string" ? [{ id: t.id.slice(0, 40), text: t.text.slice(0, 200) }] : [])).slice(0, 200) });
      }
    },
    /** A button on the card. Apply waits for the backend's answer; the others close the card now. */
    press(action: Button | "never"): void {
      const card = view.card;
      if (!card || view.applying) return;
      if (action === "apply") {
        set({ applying: true });
        return act("apply", { id: card.id });
      }
      if (action === "copy") copy(card.body);
      act(action, { id: card.id });
      drop();
      if (action === "copy") note("Copied.");
    },
    togglePanel: () => set({ panel: !view.panel }),
    todoDone(id: string): void {
      act("todo-done", { todo: id });
      set({ todos: view.todos.filter((t) => t.id !== id) });
    },
    dispose() {
      if (cardTimer) clearTimer(cardTimer);
      if (noteTimer) clearTimer(noteTimer);
    },
  };
}

export type SuggestStore = ReturnType<typeof createSuggestStore>;
