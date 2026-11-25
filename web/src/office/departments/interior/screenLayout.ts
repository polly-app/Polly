// The Media Studio's wall screens on a studio floor. The review wall's spot (`studioScreen` in
// interior/deptLayouts.ts) holds one screen, Video, filling it; Posters has a wall of its own facing
// the lift (`studioPosterScreen`), its screen filling that spot. Each shows its editor's view of one
// piece: the video over its timeline, the poster on its canvas.
//
// Pure. Offsets are in the wall's own plane (x to the viewer's right, y up), from its centre.

import type { WorkGroup } from "../types";

export type WallScreen = { group: WorkGroup; dx: number; dy: number; w: number; h: number };

/** The review wall's media screen: Video, filling the `w` × `h` spot. */
export function mediaWall(w: number, h: number): WallScreen[] {
  return [{ group: "video", dx: 0, dy: 0, w, h }];
}

/** The posters wall's screen: Posters, filling the `w` × `h` spot. */
export function posterWall(w: number, h: number): WallScreen[] {
  return [{ group: "posters", dx: 0, dy: 0, w, h }];
}

/** A media screen's markup size: 1024 px wide, as tall as its shape asks. */
export const mediaPx = (s: Pick<WallScreen, "w" | "h">): { w: number; h: number } => ({ w: 1024, h: Math.round((1024 * s.h) / s.w) });

/** The UI Studio's wall: one 16:9 screen (Designs), as large as fits the spot, centred. */
export function designWall(w: number, h: number): WallScreen[] {
  let sw = w;
  let sh = (sw * 9) / 16;
  if (sh > h) {
    sh = h;
    sw = (sh * 16) / 9;
  }
  return [{ group: "designs", dx: 0, dy: 0, w: sw, h: sh }];
}

/**
 * Which screen a point on the wall plane (offsets as above) falls on, or the nearest one when it is
 * in a gap or off the wall. Used when the view's centre does not land on a screen.
 */
export function screenAt(screens: readonly WallScreen[], dx: number, dy: number): WorkGroup {
  let best = screens[0];
  let bestD = Infinity;
  for (const s of screens) {
    const ox = Math.max(0, Math.abs(dx - s.dx) - s.w / 2);
    const oy = Math.max(0, Math.abs(dy - s.dy) - s.h / 2);
    const d = ox * ox + oy * oy;
    if (d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best.group;
}
