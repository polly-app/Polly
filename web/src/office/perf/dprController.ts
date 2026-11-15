// Adaptive device pixel ratio. Pure: no React, no three.js. Called once per ~1 s window.

export const DPR_STEP = 0.25;
export const DPR_MIN = 1;
export const DPR_HOLD_MS = 2000;
/** Consecutive windows over budget before lowering, and under 75% of budget before raising. */
export const LOWER_AFTER = 2;
export const RAISE_AFTER = 3;
export const RAISE_BELOW = 0.75;

export type DprState = {
  dpr: number;
  maxDpr: number;
  highStreak: number;
  lowStreak: number;
  sinceChangeMs: number;
};

export type DprInput = { windowP95: number; budget: number; windowMs: number };

/** The highest ratio worth rendering at: the screen's, at most 2. */
export const maxDprFor = (devicePixelRatio: number): number => Math.max(DPR_MIN, Math.min(2, devicePixelRatio || 1));

/** Starts at full resolution, and with the hold already elapsed. */
export function initDpr(maxDpr: number): DprState {
  const max = Math.max(DPR_MIN, maxDpr);
  return { dpr: max, maxDpr: max, highStreak: 0, lowStreak: 0, sinceChangeMs: DPR_HOLD_MS };
}

/** The decision for one window. Never changes the ratio twice within the hold. */
export function stepDpr(s: DprState, i: DprInput): DprState {
  const high = i.windowP95 > i.budget;
  const low = i.windowP95 < RAISE_BELOW * i.budget;
  const highStreak = high ? s.highStreak + 1 : 0;
  const lowStreak = low ? s.lowStreak + 1 : 0;
  const sinceChangeMs = s.sinceChangeMs + Math.max(i.windowMs, 0);
  const next: DprState = { ...s, highStreak, lowStreak, sinceChangeMs };
  if (sinceChangeMs < DPR_HOLD_MS) return next;
  if (highStreak >= LOWER_AFTER && s.dpr > DPR_MIN) {
    return { ...next, dpr: Math.max(DPR_MIN, s.dpr - DPR_STEP), highStreak: 0, lowStreak: 0, sinceChangeMs: 0 };
  }
  if (lowStreak >= RAISE_AFTER && s.dpr < s.maxDpr) {
    return { ...next, dpr: Math.min(s.maxDpr, s.dpr + DPR_STEP), highStreak: 0, lowStreak: 0, sinceChangeMs: 0 };
  }
  return next;
}
