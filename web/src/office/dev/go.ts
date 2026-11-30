// goTo: the map's own teleport (map/teleport.ts), so it closes views, waits for floors and picks a
// free spot exactly as the Map tab does. Resolves once the player stands there; rejects with the
// sentence the map would have shown.

import { playerControl, playerPose } from "../explore/Explorer";
import { parsePlace } from "../map/mapModel";
import { mapUi } from "../map/mapUi";
import { teleportTo, type TeleportTarget } from "../map/teleport";
import { frames } from "./canvas";

/** A place id ("spawn", "plaza", "scooter", "entrance:hq", "floor:28", "tower:<plot>:<level>"), or an agent. */
export type GoPlace = string | { agent: string };

export type Arrived = { place: string; level: number | null; x: number; z: number };

export async function goTo(place: GoPlace): Promise<Arrived> {
  let target: TeleportTarget;
  let label: string;
  if (typeof place === "string") {
    if (!parsePlace(place)) throw new Error(`"${place}" is not a place. Try spawn, plaza, scooter, entrance:hq, entrance:<plotId>, floor:<level> or tower:<plotId>:<level>.`);
    target = { kind: "place", placeId: place };
    label = place;
  } else if (place && typeof place.agent === "string") {
    target = { kind: "agent", agentId: place.agent };
    label = `agent:${place.agent}`;
  } else throw new Error("goTo takes a place id or { agent: id }.");

  const before = mapUi.get().notice?.id;
  const r = await teleportTo(target);
  if (r.status !== "arrived") {
    const notice = mapUi.get().notice;
    const words = notice && notice.id !== before ? notice.text : r.status === "cancelled" ? "A newer move took over." : "Could not go there.";
    throw new Error(`${r.status}: ${words}`);
  }
  // The placement is taken on the Explorer's next frame: wait until the body is there.
  for (let i = 0; i < 120 && (playerControl.place || Math.hypot(playerPose.x - r.x, playerPose.z - r.z) > 0.5); i++) await frames(1);
  if (Math.hypot(playerPose.x - r.x, playerPose.z - r.z) > 0.5) throw new Error("The teleport ran but the player did not land there (is the canvas drawing?).");
  return { place: label, level: r.level, x: r.x, z: r.z };
}
