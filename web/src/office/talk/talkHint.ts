// What E would do right now, for the hint over the dock. Written a few times a second by the
// director's probe (inside the canvas); read by the keys and the HUD.

import { useSyncExternalStore } from "react";

export type TalkHint = { kind: "agent"; agentId: string; name: string; role: string } | { kind: "desk" } | null;

let hint: TalkHint = null;
const listeners = new Set<() => void>();

const same = (a: TalkHint, b: TalkHint) =>
  a === b || (!!a && !!b && a.kind === b.kind && (a.kind !== "agent" || (b.kind === "agent" && a.agentId === b.agentId && a.name === b.name && a.role === b.role)));

export const talkHint = {
  get: (): TalkHint => hint,
  set(next: TalkHint) {
    if (same(hint, next)) return;
    hint = next;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const useTalkHint = (): TalkHint => useSyncExternalStore(talkHint.subscribe, talkHint.get);
