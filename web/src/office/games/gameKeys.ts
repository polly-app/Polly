// The Game Room's keys (spec game-room-play, part B), on the window ahead of the tablet's and the
// world's (main.tsx installs them after the meeting's), and only while the tablet is closed and no
// text field has focus:
//
//   at a station   E joins (chess sits you at the table; darts and bowling alone or with others)
//   in a game      Esc asks "Leave the game?" (Esc again keeps playing); in a lobby it only frees
//                  the cursor (the card's Leave leaves); on a finished game it closes the end card
//   draw & guess   Enter puts the cursor in the guess bar
//
// Keys are taken only in those states, so the talk, desk and screen keys keep E and Esc elsewhere.

import { kindOf } from "../../shared/net";
import { hubUi } from "../hub/hubUi";
import { releaseMouse } from "../explore/input";
import { closeGame, gameStore, me, myStation, sendGame, shared } from "./gameStore";
import { onGameFloorNow } from "./stations";

/** Fired on Enter in draw & guess; the guess bar takes focus. */
export const FOCUS_GUESS = "polly:game-guess";

const isEditable = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return !!el && !!el.tagName && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
};

export type GameKey = { kind: "join" } | { kind: "confirm" } | { kind: "stay" } | { kind: "free" } | { kind: "close" } | { kind: "guess" } | null;

/** What a key does in the Game Room now (pure on the store's state; exported for the tests). */
export function gameKeyAction(code: string, s = gameStore.get(), id = me(), _isShared = shared(), onFloor = onGameFloorNow()): GameKey {
  const mine = myStation(s, id);
  if (code === "Escape") {
    if (s.confirmLeave) return { kind: "stay" };
    if (!mine) return null;
    const v = s.views[mine]!;
    if (v.phase === "over") return { kind: "close" };
    // Draw & guess is left by walking out of the corner.
    if (kindOf(mine) === "draw") return null;
    // In a lobby Esc only frees the cursor; the card's Leave leaves.
    return v.phase === "playing" ? { kind: "confirm" } : { kind: "free" };
  }
  if (code === "KeyE") {
    if (!onFloor || mine || !s.near) return null;
    const v = s.views[s.near];
    if (v?.phase === "playing") return null;
    return { kind: "join" };
  }
  if (code === "Enter" || code === "NumpadEnter") {
    const d = s.views.draw;
    const g = d?.game as { phase?: string; drawer?: string } | null | undefined;
    if (d?.phase === "playing" && g?.phase === "drawing" && g.drawer !== id && (mine === "draw" || s.inCorner)) return { kind: "guess" };
  }
  return null;
}

function onKey(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || hubUi.get().open || isEditable(e.target) || isEditable(document.activeElement)) return;
  const a = gameKeyAction(e.code);
  if (!a) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.repeat) return;
  const s = gameStore.get();
  const mine = myStation(s);
  switch (a.kind) {
    case "join":
      if (s.near) sendGame({ t: "g-join", st: s.near });
      return;
    case "confirm":
      gameStore.set({ confirmLeave: true });
      return;
    case "stay":
      gameStore.set({ confirmLeave: false });
      return;
    case "free":
      releaseMouse(true);
      return;
    case "close":
      if (mine) closeGame(mine);
      return;
    case "guess":
      dispatchEvent(new Event(FOCUS_GUESS));
      return;
  }
}

let installed = false;
/** Puts the listener on the window (capture). Safe to call more than once. */
export function installGameKeys(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("keydown", onKey, true);
}
