// Where the tablet stands on a desk. Pure: no React, Three.js or DOM imports.

import type { Desk } from "../interior/types";

/** Height of the desk top above the floor. */
export const DESK_TOP_Y = 0.75;
/** How far along the desk from its centre the tablet stands: clear of the monitor, near the end. */
const ALONG = 0.6;
/** How far toward the sitter from the desk's centre line. */
const TOWARD_SITTER = 0.06;
/** The tablet is turned in toward the sitter by this much. */
const TURN_IN = 0.38;

/**
 * The tablet's place on `desk`, in HQ-local coordinates: at the sitter's right-hand end of the
 * desk, facing the sitter and turned a little toward them. `yaw` is for a model whose screen
 * faces +z at yaw 0.
 */
export function tabletPlace(desk: Desk): { x: number; z: number; yaw: number } {
  // The sitter looks along `forward`; their right hand is `right`.
  const fx = Math.sin(desk.facing);
  const fz = Math.cos(desk.facing);
  const rx = -fz;
  const rz = fx;
  return {
    x: desk.x + rx * ALONG - fx * TOWARD_SITTER,
    z: desk.z + rz * ALONG - fz * TOWARD_SITTER,
    // Facing back at the sitter, then turned toward them (they sit to the tablet's left).
    yaw: desk.facing + Math.PI - TURN_IN,
  };
}
