// The space screens: big displays on free-standing painted walls, two on every HQ office floor (one
// beside each desk pod, `desks` in layout.ts) and one on every studio floor (facing the studio's
// own wall, deptLayouts.ts). They show spaces (office/spaces/); until one is there, an empty state
// (spaces/screens/). Here: their sizes, and how a screen and its bezel hang on a wall's face.
// Pure: no React, Three.js or DOM imports.

import type { Feature, SpaceScreen } from "./types";

/** The black glass round a screen's picture: margin each side, depth off the wall, the picture's gap in front of it. */
export const SCREEN_BEZEL = { margin: 0.06, depth: 0.035, standOff: 0.005 } as const;

/**
 * An HQ work area's space wall, in the cell frame of its `desks` module (u across the cell, v
 * outward): the wall's centre line, its length and height (under the suspended lights at 3.14 m,
 * above the meeting rooms' 2.62 m glass), the 16:9 screen and its centre height (its bottom clears
 * the credenza under it), and how far the pod moves away from it.
 */
export const OFFICE_SCREENS = {
  wallU: 4.1,
  wallLength: 4.4,
  wallH: 2.9,
  w: 3.3,
  h: (3.3 * 9) / 16,
  cy: 1.76,
  podShift: -0.8,
  /** The two standing places in front of the screen: this far out from the wall's centre line, and either side of the screen's centre. */
  standU: 2.1,
  standDv: 0.6,
} as const;

/** space screens on an HQ office floor, and on a studio floor. */
export const OFFICE_SPACE_SCREENS = 2;
export const STUDIO_SPACE_SCREENS = 1;

/**
 * A screen hung on a wall's face: `face` is the point on the face behind the screen's centre,
 * `dir` the unit axis direction it faces (out of the wall, one of +-x, +-z), `y` its centre's
 * height. Returns the screen (without its id) and its bezel, a `display` feature for the shell.
 * `margin` is the black glass round the picture (the Meeting floor's frameless screens keep only
 * a thin dark edge).
 */
export function hangScreen(
  face: { x: number; z: number },
  dir: [number, number],
  w: number,
  h: number,
  y: number,
  margin: number = SCREEN_BEZEL.margin,
): { screen: Omit<SpaceScreen, "id">; bezel: Feature } {
  const { depth, standOff } = SCREEN_BEZEL;
  const facesX = Math.abs(dir[0]) > Math.abs(dir[1]);
  const s = Math.sign(facesX ? dir[0] : dir[1]);
  const a = facesX ? face.x : face.z;
  const b = a + s * depth;
  const [n0, n1] = [Math.min(a, b), Math.max(a, b)];
  const half = w / 2 + margin;
  const bezel: Feature = {
    rect: facesX ? { x0: n0, z0: face.z - half, x1: n1, z1: face.z + half } : { x0: face.x - half, z0: n0, x1: face.x + half, z1: n1 },
    y0: y - h / 2 - margin,
    y1: y + h / 2 + margin,
    finish: "display",
  };
  const off = a + s * (depth + standOff);
  const screen = { x: facesX ? off : face.x, y, z: facesX ? face.z : off, w, h, yaw: Math.atan2(facesX ? s : 0, facesX ? 0 : s) };
  return { screen, bezel };
}

/** The id of a floor's `n`th space screen (from 1): "L3-S1". */
export const spaceScreenId = (level: number, n: number): SpaceScreen["id"] => `L${level}-S${n}`;
