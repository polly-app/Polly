// The Dollhouse cut: one shared clipping plane that the HQ's materials read (see Buildings.tsx).
// The plane has the normal (0, -1, 0), so a point at height y is kept exactly when y <= constant.
// `CUT_OFF` is far above everything, so the HQ is drawn unchanged until a runtime step lowers the
// plane to the ceiling of the current floor.
//
// `three` is imported, React is not.

import { Plane, Vector3 } from "three";
import { ceilingY } from "./dimensions";

/** A constant high enough that no fragment is ever clipped. */
export const CUT_OFF = 1e6;

/** Shared by every HQ material that clips. Mutated each frame by `InteriorRuntime` and `useProbes`. */
export const CUT_PLANE = new Plane(new Vector3(0, -1, 0), CUT_OFF);

/** The plane constant: the underside of the ceiling of `level` in the Dollhouse, `CUT_OFF` otherwise. */
export function cutConstant(dollhouse: boolean, level: number, baseY: number): number {
  return dollhouse ? baseY + ceilingY(level, 0) : CUT_OFF;
}
