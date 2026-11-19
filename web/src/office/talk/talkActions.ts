// What the talk keys and buttons do: work out the seats from where everyone is, then hand the
// request to the store. The director (TalkDirector) plays it out.

import { playerPose } from "../explore/Explorer";
import { chiefOf } from "../hub/hubState";
import { hubStore } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { isHq } from "../interior/building";
import { deskStore } from "../interior/deskStore";
import { worldToLocal, worldYawToLocal } from "../interior/hqFrame";
import { interiorSession } from "../interior/interiorStore";
import { layoutFor } from "../interior/layouts";
import { CEO_LEVEL } from "../interior/specialFloors";
import { CEO_GUEST, loungeSeats, nookSeats } from "./talkPlaces";
import { talkStore } from "./talkStore";

/** The user's place and facing in the building's frame. */
export function userLocal(): { x: number; z: number; yaw: number } {
  const [x, z] = worldToLocal(playerPose.x, playerPose.z);
  return { x, z, yaw: worldYawToLocal(playerPose.yaw) };
}

const isChief = (agentId: string) => chiefOf(hubStore.get().data.agents)?.id === agentId;

/** Sits down with `agentId` here: in the floor's talk nook, or with the Chief in the sitting group. */
export function talkTo(agentId: string): boolean {
  if (!interiorSession.active || !isHq() || interiorSession.ride) return false;
  const level = interiorSession.level;
  const me = userLocal();
  const chief = isChief(agentId);
  if (chief) {
    if (level !== CEO_LEVEL) return false;
    const seats = loungeSeats([me.x, me.z]);
    return talkStore.start({ agentId, chief, level, user: seats.user, agent: seats.agent });
  }
  const layout = layoutFor(level, interiorSession.seed);
  const deskId = deskStore.get().assignment[agentId];
  const desk = layout.desks.find((d) => d.id === deskId) ?? null;
  const seats = nookSeats(layout, desk, [me.x, me.z]);
  if (!seats) return false;
  return talkStore.start({ agentId, chief, level, user: seats.user, agent: seats.agent });
}

/** From the desk: asks `agentId` to come over. They take the guest chair across the desk. */
export function callIn(agentId: string): boolean {
  if (!talkStore.get().desk) return false;
  return talkStore.call({ agentId, chief: isChief(agentId), level: CEO_LEVEL, agent: CEO_GUEST });
}

/** Ends the conversation, or gets up from the desk when there is none. */
export function stepBack(): void {
  const s = talkStore.get();
  if (s.phase === "in" || s.phase === "on") talkStore.end();
  else if (s.desk && s.phase === "off") talkStore.leaveDesk();
  if (hubUi.get().open && hubUi.get().layout === "talk") hubUi.close();
}
