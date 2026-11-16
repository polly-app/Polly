// Feature walls and wall displays: the one painted accent wall of a room, and the black display
// centred on it, as in an architect's render (a meeting room's deep green end wall with its screen,
// a kitchen's terracotta splashback, the lobby's slate blue reception backdrop). Pure: no React,
// Three.js or DOM imports. The shell draws them (`featureGeometry` in shellGeometry.ts); a layout
// adds the walls' blockers to `walkable` as plain walls.

import type { Blocker, Feature, FeatureFinish } from "./types";

/** Thickness of a feature wall: it encloses a glass partition (8 to 10 cm) it clads. */
export const FEATURE_T = 0.16;
/** A wall display (about 85 inches): width, height, the height of its centre and its depth. */
export const DISPLAY = { w: 1.9, h: 1.08, cy: 1.36, d: 0.05 } as const;

/** A feature wall on the axis-aligned line (ax, az)-(bx, bz), `height` tall, centred on the line. */
export function featureWall(ax: number, az: number, bx: number, bz: number, height: number, finish: FeatureFinish): Feature {
  const t = FEATURE_T / 2;
  const alongX = Math.abs(bx - ax) >= Math.abs(bz - az);
  return {
    rect: alongX
      ? { x0: Math.min(ax, bx), z0: az - t, x1: Math.max(ax, bx), z1: az + t }
      : { x0: ax - t, z0: Math.min(az, bz), x1: ax + t, z1: Math.max(az, bz) },
    y0: 0,
    y1: height,
    finish,
  };
}

/**
 * A display hung on the face of a feature wall: centred at (x, z) on the wall's centre line and
 * facing the unit axis direction (dx, dz), standing off the wall's face by its own depth.
 */
export function displayOn(x: number, z: number, dx: number, dz: number): Feature {
  const off = FEATURE_T / 2;
  const { w, h, cy, d } = DISPLAY;
  const facesX = Math.abs(dx) > Math.abs(dz);
  const s = facesX ? Math.sign(dx) : Math.sign(dz);
  const a = (facesX ? x : z) + s * off;
  const b = a + s * d;
  const [n0, n1] = [Math.min(a, b), Math.max(a, b)];
  return {
    rect: facesX ? { x0: n0, z0: z - w / 2, x1: n1, z1: z + w / 2 } : { x0: x - w / 2, z0: n0, x1: x + w / 2, z1: n1 },
    y0: cy - h / 2,
    y1: cy + h / 2,
    finish: "display",
  };
}

/** The blockers of a layout's feature walls (displays hang on them and block nothing more). */
export const featureBlockers = (features: readonly Feature[]): Blocker[] =>
  features.filter((f) => f.finish !== "display").map((f) => ({ rect: { ...f.rect }, height: f.y1, kind: "wall" as const }));
