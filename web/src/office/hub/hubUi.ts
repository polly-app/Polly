// Whether the tablet is open, which tab shows, and the keyboard selection in Needs you.

import { useSyncExternalStore } from "react";
import { registerDevArea } from "../dev/areas";

export type HubTab = "home" | "people" | "needs" | "chief" | "map" | "teams" | "spaces" | "market" | "settings" | "meetings";
/** The sidebar's tabs in key order, from 1. The sidebar lists Settings at its foot. */
export const HUB_TABS: readonly HubTab[] = ["home", "people", "needs", "chief", "map", "market", "settings", "meetings"];
/** The number key of a tab: "1" upward, and "0" for a tenth. */
export const tabKey = (tab: HubTab): string => String((HUB_TABS.indexOf(tab) + 1) % 10);
export const TAB_LABEL: Record<HubTab, string> = {
  home: "Home",
  people: "People",
  needs: "Needs you",
  chief: "Chief",
  map: "Map",
  teams: "Teams",
  spaces: "Spaces",
  market: "Marketplace",
  settings: "Settings",
  meetings: "Meetings",
};

export type HubUi = {
  open: boolean;
  tab: HubTab;
  /** The agent whose chat is open over the People tab, or null. */
  chatAgentId: string | null;
  /** The team whose group chat is open over the People tab (or a proposed team), or null. Teams
   *  sit with the staff in the sidebar, as group chats beside one-to-one chats. */
  chatTeamId: string | null;
  /** The agent whose profile page is open over its chat, or null; and the section shown. */
  profileId: string | null;
  profileSection: string;
  /** Needs you: the selected request and, for an approval, the focused option. */
  needsIndex: number;
  optionIndex: number;
  /** True while the player stands at the tablet on their desk (E opens it). */
  nearDesk: boolean;
  /** The sidebar folded to an icon rail. Remembered on this device. */
  sideCollapsed: boolean;
  /**
   * "full": the tablet fills the window. "talk": sitting with someone (office/talk), it stands at
   * the right, the one chat on it, the person's face left of it. Kept while the tablet lowers.
   */
  layout: "full" | "talk";
};

const SIDE_KEY = "polly.tablet.sideCollapsed";
function savedSide(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(SIDE_KEY) === "1";
  } catch {
    return false;
  }
}

let state: HubUi = { open: false, tab: "home", chatAgentId: null, chatTeamId: null, profileId: null, profileSection: "overview", needsIndex: 0, optionIndex: 0, nearDesk: false, sideCollapsed: savedSide(), layout: "full" };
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
    // Opened by hand during a talk: the full screen again, on the usual place.
    const back = state.layout === "talk" ? { tab: tab ?? "home", chatAgentId: null, chatTeamId: null } : { tab: tab ?? state.tab, chatAgentId: tab ? null : state.chatAgentId, chatTeamId: tab ? null : state.chatTeamId };
    set({ open: true, layout: "full", ...back });
  },
  /** Raises the tablet beside the person the user sits with, their chat on it. */
  openTalk(agentId: string, isChief: boolean) {
    set({ open: true, layout: "talk", tab: isChief ? "chief" : "people", chatAgentId: isChief ? null : agentId, chatTeamId: null });
  },
  close() {
    set({ open: false });
  },
  setTab(tab: HubTab) {
    set({ tab, chatAgentId: null, chatTeamId: null, profileId: null, needsIndex: 0, optionIndex: 0 });
  },
  /** Opens an agent's profile page (from its chat, a card, or right after hiring). */
  openProfile(agentId: string, section = "overview") {
    set({ open: true, profileId: agentId, profileSection: section });
  },
  setProfileSection(profileSection: string) {
    set({ profileSection });
  },
  closeProfile() {
    set({ profileId: null });
  },
  /** Opens one agent's chat. The Chief has a tab of its own. */
  openChat(agentId: string, isChief: boolean) {
    set(isChief ? { open: true, layout: "full", tab: "chief", chatAgentId: null, chatTeamId: null } : { open: true, layout: "full", tab: "people", chatAgentId: agentId, chatTeamId: null });
  },
  /** Opens a team's group chat (or a team the Chief proposes). */
  openTeam(teamId: string) {
    set({ open: true, layout: "full", tab: "people", chatAgentId: null, chatTeamId: teamId, profileId: null });
  },
  back() {
    set({ chatAgentId: null, chatTeamId: null });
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

/** A message started elsewhere (the Teams tab's "Ask the Chief for a team") that the next chat
 *  composer to open takes as its text. Read once. */
let pendingDraft = "";
export const chatDraft = {
  set(text: string) {
    pendingDraft = text;
  },
  take(): string {
    const text = pendingDraft;
    pendingDraft = "";
    return text;
  },
};

export const useHubUi = (): HubUi => useSyncExternalStore(hubUi.subscribe, hubUi.get);

// The dev hook's `tablet` area (spec dev-mcp).
registerDevArea("tablet", () => {
  const s = hubUi.get();
  return { open: s.open, section: s.tab, layout: s.layout, chatAgentId: s.chatAgentId, chatTeamId: s.chatTeamId, profileId: s.profileId, nearDesk: s.nearDesk };
});
