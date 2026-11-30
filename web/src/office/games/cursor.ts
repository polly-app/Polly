// Who has the cursor on the Game Room floor (games): joining a station (E) puts me in its lobby,
// game or end card, all of which take clicks (Start, frames, the phone, Leave, Done), so the
// director frees the cursor the moment I join and gives mouse look back when I leave. In the drawing
// corner, its Start card and its end card take clicks too, and so does my own turn to draw with the
// mouse (picking, drawing, my round's end); with my phone connected the phone draws and mouse look
// stays. While something wants the cursor the director keeps it free: a click on the world does not
// take it back to mouse look. Pure, for the director and the tests.

import { kindOf, type Station } from "../../shared/net";
import type { GameState } from "./gameStore";

/** What wants the cursor now, or null when nothing does (mouse look may have it). */
export function cursorWanted(s: GameState, mine: Station | null, corner: boolean, id = ""): string | null {
  if (mine && kindOf(mine) !== "draw") return mine;
  const d = s.views.draw;
  if (d && d.phase === "lobby" && (corner || mine === "draw")) return "draw-card";
  if (d && d.phase === "over" && mine === "draw") return "draw-card";
  if (d && d.phase === "playing" && mine === "draw" && id && !d.pads.includes(id)) {
    const g = d.game as { drawer?: string; phase?: string } | null;
    if (g?.drawer === id && (g.phase === "choosing" || g.phase === "drawing" || g.phase === "reveal")) return "draw-turn";
  }
  return null;
}
