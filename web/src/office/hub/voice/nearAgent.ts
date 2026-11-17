// The agent the player is standing at, for voice. Written by `NearAgentProbe` (inside the canvas,
// a few times a second) and read when T is pressed.

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { playerPose } from "../../explore/Explorer";
import { deskStore } from "../../interior/deskStore";
import { worldToLocal } from "../../interior/hqFrame";
import { isHq } from "../../interior/building";
import { interiorSession } from "../../interior/interiorStore";
import { layoutFor } from "../../interior/layouts";
import { CEO_LEVEL } from "../../interior/specialFloors";
import { hubStore } from "../hubStore";
import { chiefOf } from "../hubState";
import { CHIEF_SEAT } from "../office/chiefSeat";
import { nearestSeat, type Seat } from "./voiceTarget";

export const nearAgent: { id: string | null } = { id: null };

/** Where each agent of a floor sits (HQ-local), from the office's desk assignment. */
function seatsOn(level: number, seed: number): Seat[] {
  const { agents } = hubStore.get().data;
  if (level === CEO_LEVEL) {
    const chief = chiefOf(agents);
    return chief ? [{ agentId: chief.id, x: CHIEF_SEAT.x, z: CHIEF_SEAT.z }] : [];
  }
  const known = new Set(agents.map((a) => a.id));
  const desks = new Map(layoutFor(level, seed).desks.map((d) => [d.id as string, d]));
  const out: Seat[] = [];
  for (const [agentId, deskId] of Object.entries(deskStore.get().assignment)) {
    const desk = desks.get(deskId);
    if (desk && known.has(agentId)) out.push({ agentId, x: desk.seat[0], z: desk.seat[1] });
  }
  return out;
}

export function NearAgentProbe() {
  const since = useRef(0);
  useFrame((_, dt) => {
    since.current += dt;
    if (since.current < 0.25) return;
    since.current = 0;
    // In a department's tower there are no HQ desks around (its residents sit at their own places).
    if (!interiorSession.active || interiorSession.ride || interiorSession.level === 0 || !isHq()) {
      nearAgent.id = null;
      return;
    }
    const [x, z] = worldToLocal(playerPose.x, playerPose.z);
    nearAgent.id = nearestSeat(x, z, seatsOn(interiorSession.level, interiorSession.seed));
  });
  return null;
}
