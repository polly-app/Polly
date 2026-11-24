// Which hall screen the F hint is for (spec meeting-screens), checked 5 times a second on a timer
// (no useFrame): standing, the screen I walk up to and face; seated, the one I look at (1 to 4), or
// at the table the one most straight ahead. Only for someone present in a running meeting, on the
// Meeting floor. Walking away from a screen closes its menu.

import { playerPose } from "../explore/Explorer";
import { worldToLocal, worldYawToLocal } from "../interior/hqFrame";
import { MEETING_SEATS } from "../interior/meetingFloor";
import { presence } from "../multiplayer/session";
import { onMeetingFloorNow } from "./joinMeeting";
import { meetingStore } from "./meetingStore";
import { hintAllowed, screenAhead, screenInSeatView } from "./screenRules";
import { screenUi } from "./screenUi";
import { inHall } from "./seatPlaces";

export const PROMPT_MS = 200;

/** One check: sets `screenUi.near`. */
export function checkScreenPrompt(): void {
  const s = meetingStore.get();
  const me = presence.get().selfId;
  let near = null;
  if (onMeetingFloorNow() && hintAllowed(s.view, me)) {
    if (s.phase === "seated" && s.seat !== null) near = screenInSeatView(MEETING_SEATS[s.seat], s.look, undefined, (n) => s.view!.screens[n - 1].kind !== "empty")?.n ?? null;
    else if (s.phase === "off") {
      const [x, z] = worldToLocal(playerPose.x, playerPose.z);
      if (inHall(x, z)) near = screenAhead(x, z, worldYawToLocal(playerPose.yaw))?.n ?? null;
    }
  }
  const ui = screenUi.get();
  if (near !== ui.near) screenUi.set({ near });
  if (ui.menu !== null && near !== ui.menu) screenUi.closeMenu();
}

/** Starts the 5 Hz check; returns the stop function. */
export function startScreenPrompt(): () => void {
  const t = setInterval(checkScreenPrompt, PROMPT_MS);
  return () => {
    clearInterval(t);
    screenUi.set({ near: null, menu: null });
  };
}
