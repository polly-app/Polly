// The meeting's keys, on the window ahead of the tablet's and the world's (main.tsx installs this
// right after the intro's guard), and only while the tablet is closed and no text field has focus:
//
//   seated     1 to 4 turn to that screen (theater view), 0 back to the table; Esc or E stand up
//   walking    Esc stops the walk to the table
//   at a door  E asks the host to let me in (not invited, "Meeting in progress")
//   in it      Enter opens the meeting chat with the box in focus (spec meeting-agent)
//   seated     hold T to talk to the agent, let go to finish (spec meeting-agent-voice); the
//              tablet's T (talk to the nearby agent or the Chief) never fires there
//
// The hall screens' keys come first (screenKeys.ts: F at a screen, its menu, the full view's Esc),
// so Esc closes a menu or the full view before it stands me up.
//
// Digits are free in the world: the tablet reads them only while it is open (hubKeys.ts), and no
// `onShortcut` takes a digit. E and Esc are taken here only in those states, so the talk, desk
// and screen keys keep them everywhere else.

import { hubUi } from "../hub/hubUi";
import { cancelJoin } from "./joinMeeting";
import { meetingApi } from "./meetingApi";
import { meetingKeyAction } from "./meetingRules";
import { FOCUS_CHAT } from "./agentStore";
import { isPresent } from "./meetingRules";
import { meetingStore } from "./meetingStore";
import { presence } from "../multiplayer/session";
import { screenKey } from "./screenKeys";
import { holdToAsk, isHolding, letGo } from "./agentFloor";

const isEditable = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return !!el && !!el.tagName && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
};

function onKey(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || hubUi.get().open || isEditable(e.target) || isEditable(document.activeElement)) return;
  if (screenKey(e)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  const now = meetingStore.get();
  // Seated, T is hold-to-ask: down claims the floor once (repeats ignored), up lets go (onKeyUp).
  if (e.code === "KeyT" && now.phase === "seated") {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) holdToAsk();
    return;
  }
  if ((e.code === "Enter" || e.code === "NumpadEnter") && now.view && (isPresent(now.view, presence.get().selfId) || now.view.hostId === presence.get().selfId)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) dispatchEvent(new Event(FOCUS_CHAT));
    return;
  }
  const a = meetingKeyAction(e.code, now);
  if (!a) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.repeat) return;
  if (a.kind === "look") meetingStore.set({ look: a.look });
  else if (a.kind === "stand") meetingStore.set({ phase: "rise", look: 0 });
  else if (a.kind === "cancel") cancelJoin();
  else meetingApi.askJoin();
}

let installed = false;
/** Puts the listener on the window (capture). Safe to call more than once. */
export function installMeetingKeys(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKeyUp, true);
}

/** T up lets go of the agent floor, wherever the focus went meanwhile. */
function onKeyUp(e: KeyboardEvent) {
  if (e.code !== "KeyT" || !isHolding()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  letGo();
}
