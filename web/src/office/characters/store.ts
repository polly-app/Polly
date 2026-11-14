// Tiny shared store for the user's avatar and the agent reshuffle seed.
// Saved in localStorage for now; this moves to the backend once accounts exist.

import { useSyncExternalStore } from "react";
import { type Appearance, normalizeAppearance } from "./appearance";

type State = { user: Appearance; agentSalt: number };

const KEY = "polly.characters.v1";

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<State>;
      return { user: normalizeAppearance(parsed.user), agentSalt: Number(parsed.agentSalt) || 0 };
    }
  } catch {
    // Storage blocked or corrupt: fall back to defaults.
  }
  return { user: normalizeAppearance(null), agentSalt: 0 };
}

let state = load();
const listeners = new Set<() => void>();

export const characterStore = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  update(patch: Partial<State>) {
    state = { ...state, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // Not persisted; the in-memory state still applies.
    }
    listeners.forEach((l) => l());
  },
  updateUser(patch: Partial<Appearance>) {
    characterStore.update({ user: { ...state.user, ...patch } });
  },
};

export function useCharacterState(): State {
  return useSyncExternalStore(characterStore.subscribe, characterStore.get);
}

/** Asks the 3D view to fly the camera to the plaza where the characters stand. */
export const FOCUS_EVENT = "polly:focus-characters";
export const focusCharacters = () => window.dispatchEvent(new Event(FOCUS_EVENT));
