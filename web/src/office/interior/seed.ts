// The development seed slider's input rule. Pure.

import { HQ_SEED_DEFAULT } from "./dimensions";

export const SEED_MIN = 0;
export const SEED_MAX = 9999;

/** Any number to an integer in 0..9999 (NaN becomes the default seed). */
export function clampSeed(n: number): number {
  if (Number.isNaN(n)) return HQ_SEED_DEFAULT;
  return Math.min(Math.max(Math.round(n), SEED_MIN), SEED_MAX);
}
