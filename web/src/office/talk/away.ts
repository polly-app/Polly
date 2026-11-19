// Agents away from their desks on the top floor (called in to the CEO's desk). Their own floor
// leaves their chair empty until they are back (interior/InteriorAgents.tsx).

import { useSyncExternalStore } from "react";

let away: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

export const awayStore = {
  get: (): ReadonlySet<string> => away,
  set(ids: Iterable<string>) {
    const next = new Set(ids);
    if (next.size === away.size && [...next].every((id) => away.has(id))) return;
    away = next;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const useAway = (): ReadonlySet<string> => useSyncExternalStore(awayStore.subscribe, awayStore.get);
