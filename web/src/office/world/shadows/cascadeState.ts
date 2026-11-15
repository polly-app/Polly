// The live Shadow_Cascade, written by ShadowSystem before each main render and read by
// CullSystem (shadow casters) and BlobShadows (blend weights). Also the Dynamic_Caster counter.

import { type CascadeFit, cascadeBlend, cascadeEdgeDistance, CASCADE, type LightBasis, toLightSpace, type Vec3 } from "./cascadeFit";

export const cascadeState = {
  /** False while the cascade is parked (camera far from any focus, or not mounted). */
  active: false,
  fit: null as CascadeFit | null,
  basis: null as LightBasis | null,
  /** The cascade volume as packed planes (valid while `active`). */
  planes: new Float32Array(24),
};

/**
 * How much of the shadow at a world point comes from the cascade (1 inside, 0 outside, smooth
 * across the 2.5 m border band). Blob shadows fade by `1 - cascadeWeightAt(p)`.
 */
export function cascadeWeightAt(p: Vec3): number {
  const { fit, basis, active } = cascadeState;
  if (!active || !fit || !basis) return 0;
  return cascadeBlend(cascadeEdgeDistance(fit, toLightSpace(p, basis)), CASCADE.band);
}

/** The cascade's centre (world space) and half extent, or null while parked. */
export function cascadeBounds(): { centerLs: Vec3; halfExtent: number; basis: LightBasis } | null {
  const { fit, basis, active } = cascadeState;
  return active && fit && basis ? { centerLs: fit.centerLs, halfExtent: fit.halfExtent, basis } : null;
}

// ---------------------------------------------------------------------------
// Dynamic_Caster movement

let moved = false;
let tracking = false;

/**
 * Characters and other moving casters call this when they moved or animated this frame. Until
 * the first call the ShadowSystem cannot know, and re-renders the cascade every frame.
 */
export function markDynamicCasterMoved(): void {
  moved = true;
  tracking = true;
}

/** Whether a dynamic caster moved since the last call (true every frame until tracking starts). */
export function consumeDynamicMoved(): boolean {
  const m = moved || !tracking;
  moved = false;
  return m;
}
