// The media wall of a studio floor: four 16:9 screens in a 2 × 2 grid filling the one wall-screen
// spot (`studioScreen` in interior/deptLayouts.ts), so every floor has the same four, in the same
// place, with no change to the floor plan. Seen from the lounge:
//
//   Video   Posters
//   Audio   Games
//
// Pure. Offsets are in the wall's own plane (x to the viewer's right, y up), from its centre.

import type { WorkGroup } from "../types";

export type WallScreen = { group: WorkGroup; dx: number; dy: number; w: number; h: number };

/** The gap between the screens, metres. */
export const WALL_GAP = 0.1;

const ORDER: { group: WorkGroup; col: -1 | 1; row: 1 | -1 }[] = [
  { group: "video", col: -1, row: 1 },
  { group: "posters", col: 1, row: 1 },
  { group: "audio", col: -1, row: -1 },
  { group: "games", col: 1, row: -1 },
];

/** The four screens in a `w` × `h` spot: as large as fits, 16:9 each, centred. */
export function mediaWall(w: number, h: number, gap = WALL_GAP): WallScreen[] {
  let sw = (w - gap) / 2;
  let sh = (sw * 9) / 16;
  if (2 * sh + gap > h) {
    sh = (h - gap) / 2;
    sw = (sh * 16) / 9;
  }
  return ORDER.map(({ group, col, row }) => ({ group, dx: col * (sw / 2 + gap / 2), dy: row * (sh / 2 + gap / 2), w: sw, h: sh }));
}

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
