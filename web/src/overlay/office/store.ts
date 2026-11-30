// Work the user handed to the office from the notch, and how it is going (`office.py` on the
// backend). The backend sends `companion.office {state: "handoff", handoff}` through the app each
// time a card changes: sent, the Chief's step, who was briefed, each person's step, their last
// words. A card stays while the work goes on, and for `DONE_MS` after it ends. "Open" asks the
// app to show the chat of whoever has the work now (`companion.office.open`).

import type { BridgeMessage } from "../../shared/bridge";

export type PersonState = "working" | "needs_you" | "done" | "failed";
export type Person = { id: string; name: string; state: PersonState; line: string; result: string };
export type HandoffState = "sent" | "working" | "assigned" | "done" | "failed";
export type Handoff = {
  id: string;
  kind: string;
  label: string;
  title: string;
  to: { kind: "chief" | "agent" | "team"; id: string; name: string };
  state: HandoffState;
  line: string;
  reply: string;
  error: string;
  pictures: number;
  app: string;
  people: Person[];
};

/** Cards shown at once (the newest first). */
export const MAX_CARDS = 3;
/** A finished card goes by itself after this. */
export const DONE_MS = 60_000;

const STATES: readonly HandoffState[] = ["sent", "working", "assigned", "done", "failed"];
const PERSON: readonly PersonState[] = ["working", "needs_you", "done", "failed"];
const TO = ["chief", "agent", "team"] as const;
const cut = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The card as the page will show it, or null for a message that is not a usable one. */
export function readHandoff(raw: unknown): Handoff | null {
  if (!raw || typeof raw !== "object") return null;
  const h = raw as Record<string, unknown>;
  const to = (h.to ?? {}) as Record<string, unknown>;
  const id = cut(h.id, 40);
  const state = STATES.find((s) => s === h.state);
  const toKind = TO.find((k) => k === to.kind);
  if (!id || !state || !toKind) return null;
  const people = (Array.isArray(h.people) ? h.people : [])
    .slice(0, 3)
    .map((p) => p as Record<string, unknown>)
    .filter((p) => typeof p.id === "string" && ID.test(p.id))
    .map((p): Person => ({ id: p.id as string, name: cut(p.name, 40) || "Someone", state: PERSON.find((s) => s === p.state) ?? "working", line: cut(p.line, 100), result: cut(p.result, 600) }));
  return {
    id,
    kind: cut(h.kind, 20),
    label: cut(h.label, 30) || "Task",
    title: cut(h.title, 90),
    to: { kind: toKind, id: ID.test(String(to.id ?? "")) ? String(to.id) : "", name: cut(to.name, 40) || "the office" },
    state,
    line: cut(h.line, 100),
    reply: cut(h.reply, 600),
    error: cut(h.error, 160),
    pictures: typeof h.pictures === "number" && h.pictures >= 0 ? Math.min(99, Math.floor(h.pictures)) : 0,
    app: cut(h.app, 40),
    people,
  };
}

/** Who has the work now: the first person still on it, else the last who finished, else the receiver. */
export function openTarget(h: Handoff): BridgeMessage {
  const person = h.people.find((p) => p.state === "working" || p.state === "needs_you") ?? h.people[h.people.length - 1];
  if (person) return { type: "companion.office.open", agentId: person.id };
  if (h.to.kind === "team" && h.to.id) return { type: "companion.office.open", teamId: h.to.id };
  if (h.to.kind === "chief") return { type: "companion.office.open", chief: true, ...(h.to.id ? { agentId: h.to.id } : {}) };
  return h.to.id ? { type: "companion.office.open", agentId: h.to.id } : { type: "companion.office.open", chief: true };
}

export const isOver = (h: Handoff) => h.state === "done" || h.state === "failed";

export type OfficeDeps = {
  send(msg: BridgeMessage): void;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
};

export function createOfficeStore({ send, setTimer = setTimeout, clearTimer = clearTimeout }: OfficeDeps) {
  let cards: readonly Handoff[] = [];
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const listeners = new Set<() => void>();
  const set = (next: readonly Handoff[]) => {
    cards = next;
    listeners.forEach((l) => l());
  };
  const unTime = (id: string) => {
    const t = timers.get(id);
    if (t !== undefined) clearTimer(t);
    timers.delete(id);
  };
  const dismiss = (id: string) => {
    unTime(id);
    set(cards.filter((c) => c.id !== id));
  };

  return {
    get: () => cards,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    handle(m: BridgeMessage): void {
      if (m.type !== "companion.office" || m.state !== "handoff") return;
      const h = readHandoff(m.handoff);
      if (!h) return;
      const rest = cards.filter((c) => c.id !== h.id);
      const known = rest.length !== cards.length;
      // An update keeps its place; a new card goes on top.
      const next = known ? cards.map((c) => (c.id === h.id ? h : c)) : [h, ...rest];
      for (const dropped of next.slice(MAX_CARDS)) unTime(dropped.id);
      set(next.slice(0, MAX_CARDS));
      unTime(h.id);
      if (isOver(h)) timers.set(h.id, setTimer(() => dismiss(h.id), DONE_MS));
    },
    dismiss,
    open(id: string) {
      const h = cards.find((c) => c.id === id);
      if (h) send(openTarget(h));
    },
    dispose() {
      for (const id of [...timers.keys()]) unTime(id);
    },
  };
}

export type OfficeStore = ReturnType<typeof createOfficeStore>;
