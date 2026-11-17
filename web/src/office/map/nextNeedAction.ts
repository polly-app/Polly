// The G key: go to whoever needs the user next (the oldest ask in Needs you), and make it obvious
// what they are waiting for. Pressing again goes to the next oldest and wraps after the last.

import { hubStore } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { mapUi } from "./mapUi";
import { type NeedStop, nextAfter, orderedNeeds } from "./nextNeed";
import { teleportTo } from "./teleport";

/** The stop the walk was last at. */
let cursor: NeedStop | null = null;

/** Opens Needs you in the tablet with this ask selected. */
export function openNeed(approvalId: string): void {
  const index = hubStore.get().data.approvals.findIndex((a) => a.id === approvalId);
  hubUi.open("needs");
  if (index >= 0) hubUi.selectNeed(index);
  mapUi.setPrompt(null);
}

export async function goToNextNeed(): Promise<void> {
  mapUi.warmUp();
  const stops = orderedNeeds(hubStore.get().data.approvals);
  const next = nextAfter(cursor, stops);
  if (!next) {
    mapUi.say("Nothing needs you right now.");
    return;
  }
  const before = cursor;
  cursor = next;
  const tabletOpen = hubUi.get().open;
  const result = await teleportTo({ kind: "agent", agentId: next.agentId }, { keepTablet: true });
  if (result.status === "cancelled") return;
  if (result.status === "blocked") {
    // Nothing moved: the same stop is next when the key is pressed again.
    cursor = before;
    return;
  }
  if (!hubStore.get().data.approvals.some((a) => a.id === next.approvalId)) return; // answered meanwhile
  // With the tablet open, or when the agent cannot be walked to, the ask opens in Needs you.
  // Out in the world a small prompt shows it, so the user can answer on the spot.
  if (result.status === "unreachable" || tabletOpen || hubUi.get().open) openNeed(next.approvalId);
  else mapUi.setPrompt({ agentId: next.agentId, approvalId: next.approvalId, level: result.level, x: result.x, z: result.z });
}

/** For tests and hot reload: forget where the walk was. */
export function resetNeedWalk(): void {
  cursor = null;
}
