// Where the wall task board hangs on a team floor: over the display of the meeting room, which
// every office floor has, on the room's painted end wall. Pure.

import type { Feature, FloorLayout } from "../interior/types";

/** The board is 16:9, this wide at most, with its centre this high above the floor. */
export const BOARD = { width: 2.8, aspect: 16 / 9, centerY: 1.5, margin: 0.3, standOff: 0.02 } as const;

export type BoardPlace = { x: number; z: number; yaw: number; width: number; height: number; y: number };

const centre = (f: Feature) => ({ x: (f.rect.x0 + f.rect.x1) / 2, z: (f.rect.z0 + f.rect.z1) / 2 });

/** The nearest feature wall behind a display (within 0.5 m), or null. */
function wallBehind(display: Feature, features: readonly Feature[]): Feature | null {
  const d = centre(display);
  // A display is thin along the axis it faces.
  const facesX = display.rect.x1 - display.rect.x0 < display.rect.z1 - display.rect.z0;
  let wall: Feature | null = null;
  let best = Infinity;
  for (const w of features) {
    if (w.finish === "display") continue;
    const c = centre(w);
    const along = facesX ? d.z >= w.rect.z0 && d.z <= w.rect.z1 : d.x >= w.rect.x0 && d.x <= w.rect.x1;
    const gap = Math.abs(facesX ? d.x - c.x : d.z - c.z);
    if (along && gap < best) {
      best = gap;
      wall = w;
    }
  }
  return wall && best <= 0.5 ? wall : null;
}

/**
 * The board's place on a floor, or null when the floor has no wall display. The meeting room's
 * display (on its `accentMeeting` end wall) comes first: an office floor's Pages screens have
 * displays too, and the board never goes on them.
 */
export function boardPlace(layout: FloorLayout): BoardPlace | null {
  const features = layout.features ?? [];
  const hung = features.filter((f) => f.finish === "display").map((display) => ({ display, wall: wallBehind(display, features) }));
  const pick = hung.find((h) => h.wall?.finish === "accentMeeting") ?? hung[0];
  if (!pick) return null;
  const { display, wall } = pick;
  if (!wall) return null;
  const d = centre(display);
  const facesX = display.rect.x1 - display.rect.x0 < display.rect.z1 - display.rect.z0;
  const w = centre(wall);
  const sign = Math.sign(facesX ? d.x - w.x : d.z - w.z) || 1;
  const wallLength = facesX ? wall.rect.z1 - wall.rect.z0 : wall.rect.x1 - wall.rect.x0;
  const width = Math.min(BOARD.width, wallLength - BOARD.margin * 2);
  if (width < 1.2) return null;
  const height = Math.min(width / BOARD.aspect, wall.y1 - 0.9);
  // In front of the display's face, looking out from the wall.
  const face = facesX ? (sign > 0 ? display.rect.x1 : display.rect.x0) : sign > 0 ? display.rect.z1 : display.rect.z0;
  const off = face + sign * BOARD.standOff;
  return {
    x: facesX ? off : d.x,
    z: facesX ? d.z : off,
    // A plane faces +z at yaw 0.
    yaw: facesX ? (sign > 0 ? Math.PI / 2 : -Math.PI / 2) : sign > 0 ? 0 : Math.PI,
    width,
    height,
    y: Math.max(BOARD.centerY, height / 2 + 0.55),
  };
}
