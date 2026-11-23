// Where the agents of the mounted floors are right now. `InteriorAgents` puts each agent's brain
// here while its floor is mounted and takes it out again; the map and its teleport read
// `brain.pose` (HQ-local metres) from it. A plain map: nothing subscribes, nothing runs per frame.

import type { Pose } from "./agentBehavior";

export type LiveAgent = { level: number; brain: { readonly pose: Pose } };

/** Agent id to its floor and brain, for agents on mounted floors only. */
export const liveAgents = new Map<string, LiveAgent>();

/**
 * The same for the residents of the department tower the player is in (departments/interior/
 * DeptFloor.tsx), in the tower's frame. Kept apart from `liveAgents`, whose levels and poses the
 * HQ map reads as the HQ's.
 */
export const towerAgents = new Map<string, LiveAgent>();
