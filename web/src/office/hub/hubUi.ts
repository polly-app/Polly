// Whether the tablet is open, which tab shows, and the keyboard selection in Needs you.

import { useSyncExternalStore } from "react";

export type HubTab = "home" | "people" | "needs" | "chief" | "map" | "teams" | "settings";
export const HUB_TABS: readonly HubTab[] = ["home", "people", "needs", "chief", "map", "teams", "settings"];
export const TAB_LABEL: Record<HubTab, string> = { home: "Home", people: "People", needs: "Needs you", chief: "Chief", map: "Map", teams: "Teams", settings: "Settings" };

export type HubUi = {
  open: boolean;
  tab: HubTab;
  /** The agent whose chat is open over the People tab, or null. */
  chatAgentId: string | null;
  /** Needs you: the selected request and, for an approval, the focused option. */
  needsIndex: number;
  optionIndex: number;
  /** True while the player stands at the tablet on their desk (E opens it). */
  nearDesk: boolean;
  /** The sidebar folded to an icon rail. Remembered on this device. */
  sideCollapsed: boolean;
};

const SIDE_KEY = "polly.tablet.sideCollapsed";
function savedSide(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(SIDE_KEY) === "1";
  } catch {
    return false;
  }
}

let state: HubUi = { open: false, tab: "home", chatAgentId: null, needsIndex: 0, optionIndex: 0, nearDesk: false, sideCollapsed: savedSide() };
const listeners = new Set<() => void>();
function set(patch: Partial<HubUi>) {
  const next = { ...state, ...patch };
  if ((Object.keys(next) as (keyof HubUi)[]).every((k) => next[k] === state[k])) return;
  state = next;
  listeners.forEach((l) => l());
}

export const hubUi = {
  get: (): HubUi => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  open(tab?: HubTab) {
    set({ open: true, tab: tab ?? state.tab, chatAgentId: tab ? null : state.chatAgentId });
  },
  close() {
    set({ open: false });
  },
  setTab(tab: HubTab) {
    set({ tab, chatAgentId: null, needsIndex: 0, optionIndex: 0 });
  },
  /** Opens one agent's chat. The Chief has a tab of its own. */
  openChat(agentId: string, isChief: boolean) {
    set(isChief ? { open: true, tab: "chief", chatAgentId: null } : { open: true, tab: "people", chatAgentId: agentId });
  },
  back() {
    set({ chatAgentId: null });
  },
  selectNeed(needsIndex: number, optionIndex = 0) {
    set({ needsIndex, optionIndex });
  },
  setNearDesk(nearDesk: boolean) {
    set({ nearDesk });
  },
  setSideCollapsed(sideCollapsed: boolean) {
    set({ sideCollapsed });
    try {
      localStorage.setItem(SIDE_KEY, sideCollapsed ? "1" : "0");
    } catch {
      // Private window or blocked storage: it just is not remembered.
    }
  },
};

export const useHubUi = (): HubUi => useSyncExternalStore(hubUi.subscribe, hubUi.get);
