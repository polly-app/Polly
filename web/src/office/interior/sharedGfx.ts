// GPU resources shared by every interior mount: unit primitives, the octagon plates and one
// material per palette role. They live for the whole session and are never disposed, so mounting
// or unmounting a floor only creates and frees per-mount buffers (see Requirement 8).

import { lookKey } from "./building";
import { BoxGeometry, CylinderGeometry, MeshBasicMaterial, MeshStandardMaterial, Shape, ShapeGeometry, SphereGeometry } from "three";
import { GLASS_DIAG, GLASS_HALF, WALL_INSET } from "./dimensions";
import { Palette, paletteFor, type SurfaceRole } from "./palette";
import type { Theme } from "./themes";

/** Unit box centred on the origin: scale it to size. */
export const UNIT_BOX = new BoxGeometry(1, 1, 1);
export const UNIT_SPHERE = new SphereGeometry(0.5, 12, 8);
export const UNIT_CYLINDER = new CylinderGeometry(0.5, 0.5, 1, 12);

/** Corner points of the wall octagon (HQ-local x, z), counter-clockwise seen from above. */
export function octagonPoints(): [number, number][] {
  const half = GLASS_HALF - WALL_INSET;
  const cut = GLASS_DIAG - WALL_INSET * Math.SQRT2 - half; // where a diagonal meets a straight face
  return [
    [-cut, -half], [cut, -half], [half, -cut], [half, cut],
    [cut, half], [-cut, half], [-half, cut], [-half, -cut],
  ];
}

function octagonShape(): Shape {
  const pts = octagonPoints();
  const shape = new Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) shape.lineTo(p[0], p[1]);
  shape.closePath();
  return shape;
}

/** The floor plate, facing up, in the plane y = 0. */
export const OCTAGON_FLOOR = new ShapeGeometry(octagonShape()).rotateX(-Math.PI / 2);
/** The ceiling plate, facing down, in the plane y = 0. */
export const OCTAGON_CEILING = new ShapeGeometry(octagonShape()).rotateX(Math.PI / 2);

const materials = new Map<SurfaceRole, MeshStandardMaterial>();

/** The shared material for a palette role, created on first use. */
export function roleMaterial(role: SurfaceRole): MeshStandardMaterial {
  let m = materials.get(role);
  if (!m) {
    m = new MeshStandardMaterial({ color: Palette[role], roughness: 0.85, metalness: 0 });
    materials.set(role, m);
  }
  return m;
}

const themed = new Map<string, MeshStandardMaterial>();

/**
 * The shared material for a palette role in a given theme, created on first use from
 * `paletteFor(theme)`. At most one per (theme, role): a theme change never grows the cache past
 * two themes' worth.
 */
export function themedMaterial(theme: Theme, role: SurfaceRole): MeshStandardMaterial {
  const key = `${lookKey(theme)}:${role}`;
  let m = themed.get(key);
  if (!m) {
    m = new MeshStandardMaterial({ color: paletteFor(theme)[role], roughness: 0.85, metalness: 0 });
    themed.set(key, m);
  }
  return m;
}

const glowing = new Map<string, MeshBasicMaterial>();

/**
 * An unlit material for a palette role in a theme: light panels and screens, which should look
 * like they glow whatever the lighting. One per (theme, role), kept for the session.
 */
export function glowMaterial(theme: Theme, role: SurfaceRole): MeshBasicMaterial {
  const key = `${lookKey(theme)}:${role}`;
  let m = glowing.get(key);
  if (!m) {
    m = new MeshBasicMaterial({ color: paletteFor(theme)[role], toneMapped: false });
    glowing.set(key, m);
  }
  return m;
}

const glassPanes = new Map<string, MeshStandardMaterial>();

/** Interior glass (meeting rooms): faintly tinted, glossy, see-through. One per theme. */
export function glassMaterial(theme: Theme): MeshStandardMaterial {
  let m = glassPanes.get(lookKey(theme));
  if (!m) {
    m = new MeshStandardMaterial({
      color: paletteFor(theme).glass,
      transparent: true,
      opacity: 0.2,
      roughness: 0.05,
      metalness: 0.1,
      depthWrite: false,
    });
    glassPanes.set(lookKey(theme), m);
  }
  return m;
}
