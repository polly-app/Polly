// Character detail by distance (Requirement 9). Pure: no React or three.js.
//
// - near: in the frustum and within the Near_Zone; skeleton every frame, full detail
// - far: in the frustum beyond it; skeleton at `farHz` (20 Hz), mip-biased textures
// - offscreen: outside the frustum; no skeleton updates, not drawn, animation time still advances
//
// `stepCadence` keeps the animation time exact in every tier: whatever is not applied to the mixer
// this frame stays pending and is applied on the next update, so after any sequence of frames the
// applied time plus the pending time equals the sum of the frame deltas. A character that comes
// back on screen gets all pending time in that same frame, so it shows the pose of its current
// animation time (9.4).

export type Tier = "near" | "far" | "offscreen";

export const NEAR_ZONE = 25;
export const FAR_HZ = 20;

export function tierFor(inFrustum: boolean, distance: number, nearZone = NEAR_ZONE): Tier {
  if (!inFrustum) return "offscreen";
  return distance <= nearZone ? "near" : "far";
}

/** Whether to update the skeleton this frame, given the time since its last update. */
export function shouldUpdateSkeleton(tier: Tier, sinceLastUpdate: number, farHz = FAR_HZ): boolean {
  if (tier === "near") return true;
  if (tier === "offscreen") return false;
  // A hair of tolerance so frame times that add up to exactly the period are not one frame late.
  return sinceLastUpdate >= 1 / farHz - 1e-6;
}

export type Cadence = {
  /** Animation time not yet given to the mixer, in seconds. */
  pending: number;
  /** Time since the last skeleton update, in seconds. */
  since: number;
  tier: Tier;
};

export const createCadence = (): Cadence => ({ pending: 0, since: 0, tier: "near" });

/**
 * Advances the cadence by one frame of `dt` seconds in `tier`. Returns the time to apply to the
 * mixer now (0 when the skeleton is not updated this frame). Mutates `c`.
 */
export function stepCadence(c: Cadence, tier: Tier, dt: number, farHz = FAR_HZ): number {
  const returning = c.tier === "offscreen" && tier !== "offscreen";
  c.tier = tier;
  c.pending += dt;
  c.since += dt;
  if (!returning && !shouldUpdateSkeleton(tier, c.since, farHz)) return 0;
  const apply = c.pending;
  c.pending = 0;
  c.since = 0;
  return apply;
}
