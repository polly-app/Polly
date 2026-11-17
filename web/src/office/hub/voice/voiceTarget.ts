// Who a voice conversation is with: the agent whose chat is open in the tablet, else the agent
// the player is standing at, else the Chief. Pure.

import type { HubTab } from "../hubUi";

export type VoiceTargetInput = {
  open: boolean;
  tab: HubTab;
  chatAgentId: string | null;
  chiefId: string | null;
  /** The agent the player is standing at, or null. */
  nearAgentId: string | null;
};

export function pickVoiceTarget(i: VoiceTargetInput): string | null {
  if (i.open && i.tab === "people" && i.chatAgentId) return i.chatAgentId;
  if (i.open && i.tab === "chief") return i.chiefId;
  if (!i.open && i.nearAgentId) return i.nearAgentId;
  return i.chiefId;
}

export type Seat = { agentId: string; x: number; z: number };

/** How close (metres, on the floor) counts as standing at someone's desk. */
export const NEAR_RADIUS = 3;

/** The agent whose seat is closest to (x, z), within `radius`; null when nobody is that close. */
export function nearestSeat(x: number, z: number, seats: readonly Seat[], radius = NEAR_RADIUS): string | null {
  let best: string | null = null;
  let bestD = radius;
  for (const s of seats) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d <= bestD) {
      bestD = d;
      best = s.agentId;
    }
  }
  return best;
}
