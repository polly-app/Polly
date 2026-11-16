// The desk tablets that are in the scene right now, by agent id, and the one the walking player
// can reach. The camera zoom reads the first; the "E to open" hint reads the second.

import { useSyncExternalStore } from "react";
import type { Object3D } from "three";

export const tabletAnchors = new Map<string, Object3D>();

let near: string | null = null;
const listeners = new Set<() => void>();

export const nearTablet = {
  get: (): string | null => near,
  set(next: string | null) {
    if (next === near) return;
    near = next;
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

export const useNearTablet = (): string | null => useSyncExternalStore(nearTablet.subscribe, nearTablet.get);
