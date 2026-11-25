// The team chat's own bits of UI state: whether its details panel is open, and text to start the
// composer with. Which team is open is the tablet's (hubUi.chatTeamId). Anything can open a team:
// a sidebar row, the proposal card in the Chief's chat, a team note in an agent's chat, a space.

import { useSyncExternalStore } from "react";
import { hubUi } from "../hub/hubUi";

export type TeamsUi = {
  /** The right-hand panel: members, routine, space. */
  details: boolean;
  /** Text to put in the composer when the chat opens (from "Ask the team" elsewhere). */
  draft: string;
};

let state: TeamsUi = { details: true, draft: "" };
const listeners = new Set<() => void>();
const set = (patch: Partial<TeamsUi>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const teamsUi = {
  get: (): TeamsUi => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Opens the tablet on a team's chat (or a proposal), with an optional draft message. */
  open(id: string, draft = "") {
    set({ draft });
    hubUi.openTeam(id);
  },
  takeDraft(): string {
    const draft = state.draft;
    if (draft) state = { ...state, draft: "" };
    return draft;
  },
  toggleDetails() {
    set({ details: !state.details });
  },
};

export const useTeamsUi = (): TeamsUi => useSyncExternalStore(teamsUi.subscribe, teamsUi.get);
