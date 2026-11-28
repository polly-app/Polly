// Join: to the Meeting floor (the lift when the player stands in an HQ lift cabin, else the map's
// teleport), then the director walks the body into the hall, on to the seat the room gives and
// sits it down (MeetingDirector.tsx).

import { playerControl, playerPose } from "../explore/Explorer";
import { hubUi } from "../hub/hubUi";
import { isHq } from "../interior/building";
import { worldToLocal } from "../interior/hqFrame";
import { interiorSession, interiorStore } from "../interior/interiorStore";
import { liftFrame } from "../interior/liftFrame";
import { MEETING_LEVEL } from "../interior/specialFloors";
import { teleportTo } from "../map/teleport";
import { meetingStore } from "./meetingStore";

/** On the Meeting floor of the HQ now, with no ride running. */
export const onMeetingFloorNow = (): boolean => interiorSession.active && isHq() && interiorSession.level === MEETING_LEVEL && !interiorSession.ride;

/** The player stands in the lift cabin of the HQ floor they are on. */
function inCabin(): boolean {
  if (!interiorSession.active || !isHq() || interiorSession.ride) return false;
  const c = liftFrame(interiorSession.level).cabin;
  const [x, z] = worldToLocal(playerPose.x, playerPose.z);
  return x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1;
}

/** Resolves once the ride to the Meeting floor has opened its doors there, or false after `ms`. */
function rideThere(ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      if (onMeetingFloorNow()) return resolve(true);
      if (performance.now() - started > ms || (!interiorStore.get().ride && interiorSession.level !== MEETING_LEVEL && performance.now() - started > 1500)) return resolve(false);
      setTimeout(check, 200);
    };
    check();
  });
}

let run = 0;

/** Takes me to the meeting and to a seat. Called from Join on the invite card or in the tablet. */
export async function joinMeeting(): Promise<void> {
  const id = ++run;
  const m = meetingStore.get();
  if (!m.view || m.joining) return;
  meetingStore.set({ joining: true, notice: null, hiddenFor: m.view.id });
  hubUi.close();
  if (!onMeetingFloorNow()) {
    let there = false;
    if (inCabin() && interiorStore.startRide(MEETING_LEVEL)) there = await rideThere(30_000);
    else there = (await teleportTo({ kind: "place", placeId: `floor:${MEETING_LEVEL}` })).status === "arrived";
    if (id !== run) return;
    if (!there) {
      meetingStore.set({ joining: false, hiddenFor: null });
      return;
    }
    // The placement lands on a later frame (the floor's first frame can be long, and a hidden
    // tab draws none): wait for it, so the director never sees it pending and drops the walk.
    const t0 = performance.now();
    while ((playerControl.place || playerControl.glide || !onMeetingFloorNow()) && performance.now() - t0 < 20_000) await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    if (id !== run) return;
    if (!onMeetingFloorNow()) {
      meetingStore.set({ joining: false, hiddenFor: null });
      return;
    }
  }
  meetingStore.set({ phase: "walk" });
}

/** Stops a join on the way (Esc, the meeting ended, the player left the floor). */
export function cancelJoin(): void {
  run++;
  const s = meetingStore.get();
  if (s.joining || s.phase === "walk") meetingStore.set({ joining: false, phase: s.phase === "walk" ? "off" : s.phase });
}

/** From standing in the hall: walk back to my seat and sit. */
export function takeSeat(): void {
  if (!onMeetingFloorNow() || meetingStore.get().phase !== "off") return;
  run++;
  hubUi.close();
  meetingStore.set({ joining: true, phase: "walk", notice: null });
}
