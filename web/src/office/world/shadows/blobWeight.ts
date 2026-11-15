// The blob shadow crossfade rule. Pure.

/** Seconds for a full crossfade between blob and real shadow (Requirement 13.2: at least 0.3 s). */
export const BLOB_FADE_S = 0.4;

/** Moves `weight` toward `target` at 1 / fadeS per second, never past it. */
export function stepBlobWeight(weight: number, target: number, dt: number, fadeS = BLOB_FADE_S): number {
  const step = dt / fadeS;
  return weight < target ? Math.min(target, weight + step) : Math.max(target, weight - step);
}
