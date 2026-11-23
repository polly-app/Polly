// Sitting down with an agent. One conversation at a time; one place for the user to sit.
//
// Phases of a conversation:
//   in    the world dips to black (the user pressed E at an agent); nothing has moved yet
//   on    both are seated, face to face, the agent's chat open on the tablet beside its face. A
//         called-in agent (`arrival` "call") appears beside the guest chair in a puff of dust and
//         is still sitting down until `arrived`.
//   out   the tablet goes down, the agent gets up and walks back to its desk, the user stands
//   off   nothing
//
// Separately, `desk`: the user sits in the executive chair on the top floor, where they can call
// anyone in. A conversation started there keeps the user in the chair.
//
// The store holds state only; TalkDirector (in the canvas) runs the clock, moves the bodies and
// the camera. Pure: no React, Three.js or DOM imports (the hook is in useTalk.ts).

import type { Spot } from "../interior/types";
import type { UserSeat } from "./talkPlaces";

export type TalkPhase = "off" | "in" | "on" | "out";

export type TalkState = {
  phase: TalkPhase;
  /** Who the conversation is with. */
  agentId: string | null;
  /** The Chief of Staff (drawn by the top-floor office, not by a floor's agents). */
  chief: boolean;
  /** The building the conversation happens in: the HQ, or a department's tower (building.ts ids). */
  building: string;
  /** The level the conversation happens on. */
  level: number;
  /** The user's seat, and the agent's. */
  user: UserSeat | null;
  agent: Spot | null;
  /** "cut": both are seated at once behind the dip to black. "call": the agent appears beside its chair and sits. */
  arrival: "cut" | "call";
  /** The agent has sat down: the conversation framing and the tablet follow. */
  arrived: boolean;
  /** The user sits at the desk on the top floor. */
  desk: boolean;
  /** Bumps on every change of phase or of `desk`, so the director can tell a new move from an old one. */
  seq: number;
};

const OFF: TalkState = { phase: "off", agentId: null, chief: false, building: "", level: 0, user: null, agent: null, arrival: "cut", arrived: false, desk: false, seq: 0 };

let state: TalkState = OFF;
const listeners = new Set<() => void>();

function set(patch: Partial<TalkState>, bump = true) {
  state = { ...state, ...patch, seq: bump ? state.seq + 1 : state.seq };
  listeners.forEach((l) => l());
}

export type TalkRequest = {
  agentId: string;
  chief: boolean;
  building: string;
  level: number;
  user: UserSeat | null;
  agent: Spot;
};

export const talkStore = {
  get: (): TalkState => state,
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => void listeners.delete(l);
  },

  /** True while a conversation runs or ends, or the user sits at the desk: the world is staged. */
  busy: (): boolean => state.phase !== "off" || state.desk,

  /** Sits down with an agent where both are now (E at an agent): dips to black first. */
  start(r: TalkRequest): boolean {
    if (state.phase !== "off") return false;
    set({ phase: "in", agentId: r.agentId, chief: r.chief, building: r.building, level: r.level, user: r.user, agent: r.agent, arrival: "cut", arrived: false });
    return true;
  },

  /** From the desk: calls someone in. They appear beside the guest chair and sit; the user stays seated. */
  call(r: Omit<TalkRequest, "user">): boolean {
    if (state.phase !== "off" || !state.desk) return false;
    set({ phase: "on", agentId: r.agentId, chief: r.chief, building: r.building, level: r.level, user: null, agent: r.agent, arrival: "call", arrived: false });
    return true;
  },

  /** The dip to black is at its darkest: both are seated now. */
  seated(): void {
    if (state.phase === "in") set({ phase: "on", arrived: true });
  },

  /** A called-in agent has sat down. */
  arrived(): void {
    if (state.phase === "on" && !state.arrived) set({ arrived: true }, false);
  },

  /** Ends the conversation: the agent goes back to work, the user stands (unless at the desk). */
  end(): void {
    if (state.phase === "in") {
      // Nothing has moved yet: just lift the dip.
      set({ ...OFF, desk: state.desk });
      return;
    }
    if (state.phase === "on") set({ phase: "out" });
  },

  /** The ending has played out (the user is on their feet, the camera back behind them). */
  done(): void {
    if (state.phase === "out") set({ ...OFF, desk: state.desk });
  },

  /** The user sits down at the desk (the director dips to black and seats them). */
  sitAtDesk(): void {
    if (state.phase === "off" && !state.desk) set({ desk: true });
  },

  /** The user gets up from the desk, ending any conversation there first. */
  leaveDesk(): void {
    if (!state.desk) return;
    if (state.phase !== "off") talkStore.end();
    set({ desk: false });
  },

  /** Drops everything at once (the user left the floor, the building, or the scene unmounted). */
  reset(): void {
    if (state.phase !== "off" || state.desk) set({ ...OFF });
  },
};
