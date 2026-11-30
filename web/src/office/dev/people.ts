// The dev hook's `people` area: every person the page can place, in world metres, nearest to the
// player first (state() clips long lists, so the far ones drop off). Agents come from the maps the
// mounted floors fill (interior/agentPoses.ts: `liveAgents` in the HQ's frame, `towerAgents` in the
// current tower's); peers from the multiplayer session, drawn where RemotePeople draws them.
// The `look` step of tools/dev-mcp resolves `person:<id>` from this.
//
// Registered by install.ts, so it loads with the hook only and costs the main chunk nothing.

import { agentStore } from "../agents/agentStore";
import { liveAgents, towerAgents } from "../interior/agentPoses";
import { HQ, localToWorld } from "../interior/hqFrame";
import { rosterStore } from "../interior/roster";
import { playerPose } from "../explore/Explorer";
import { INTERP_DELAY_MS, sample, serverNow } from "../multiplayer/interp";
import { clock, peers } from "../multiplayer/session";
import { teamsStore } from "../teams/teamsStore";
import { lotPoint } from "../world/city";
import { registerDevArea } from "./areas";

export type DevPerson = { id: string; name: string; kind: "agent" | "peer"; x: number; z: number; floor: number | null; building?: string };

/** Sorts by distance to (px, pz), nearest first, and adds the distance. Pure. */
export function nearestFirst(people: DevPerson[], px: number, pz: number): Array<DevPerson & { distance: number }> {
  return people
    .map((p) => ({ ...p, distance: Math.round(Math.hypot(p.x - px, p.z - pz) * 100) / 100 }))
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
}

function names(): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of teamsStore.get().teams) for (const p of t.people) out.set(p.id, p.name);
  for (const a of rosterStore.get()) out.set(a.id, a.name);
  for (const a of agentStore.get().agents) out.set(a.id, a.name);
  return out;
}

export function readPeople(): { count: number; people: Array<DevPerson & { distance: number }> } {
  const name = names();
  const list: DevPerson[] = [];
  for (const [id, live] of liveAgents) {
    const [x, z] = lotPoint(HQ, live.brain.pose.x, live.brain.pose.z);
    list.push({ id, name: name.get(id) ?? id, kind: "agent", x, z, floor: live.level, building: "hq" });
  }
  for (const [id, live] of towerAgents) {
    const [x, z] = localToWorld(live.brain.pose.x, live.brain.pose.z);
    list.push({ id, name: name.get(id) ?? id, kind: "agent", x, z, floor: live.level, building: "tower" });
  }
  const now = serverNow(clock, performance.now()) - INTERP_DELAY_MS;
  for (const peer of peers.values()) {
    const v = sample(peer.track, now);
    if (!v) continue;
    list.push({ id: peer.id, name: peer.name, kind: "peer", x: v.x, z: v.z, floor: v.sp.k === "building" ? v.sp.level : null, ...(v.sp.k === "building" ? { building: v.sp.id } : {}) });
  }
  return { count: list.length, people: nearestFirst(list, playerPose.x, playerPose.z) };
}

registerDevArea("people", readPeople);
