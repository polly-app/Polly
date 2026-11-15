// Adaptive device pixel ratio. Pure: no React, no three.js. Called once per ~1 s window.
//
// rAF intervals on a vsynced display are whole refresh intervals: a frame that makes it takes one
// interval (16.7 ms at 60 Hz), a frame that misses takes two or more. So the signal is dropped
// frames, not "frame time below budget" (that never happens on a vsynced display):
// - over budget: the window's P95 is above 1.2 x budget (more than 5% of frames missed vsync);
// - on time: the window's P95 is within 1.1 x budget (every frame but jitter made it).
// Lowering after a miss sets a ceiling at the new ratio, so the ratio that dropped frames isn't
// retried at once; the ceiling lifts after a back-off that doubles each time (30 s up to 5 min).

export const DPR_STEP = 0.25;
export const DPR_MIN = 1;
export const DPR_HOLD_MS = 2000;
/** Consecutive windows over budget before lowering, and on time before raising. */
export const LOWER_AFTER = 2;
export const RAISE_AFTER = 3;
export const OVER_BUDGET = 1.2;
export const ON_TIME = 1.1;
export const BACKOFF_MIN_MS = 30_000;
export const BACKOFF_MAX_MS = 300_000;

export type DprState = {
  dpr: number;
  maxDpr: number;
  highStreak: number;
  lowStreak: number;
  sinceChangeMs: number;
  /** Highest ratio allowed while `ceilingMs` > 0. */
  ceiling: number;
  ceilingMs: number;
  /** The next back-off length. */
  backoffMs: number;
};

export type DprInput = { windowP95: number; budget: number; windowMs: number };

/** The highest ratio worth rendering at: the screen's, at most 2. */
export const maxDprFor = (devicePixelRatio: number): number => Math.max(DPR_MIN, Math.min(2, devicePixelRatio || 1));

export const isOverBudget = (p95: number, budget: number): boolean => p95 > OVER_BUDGET * budget;
export const isOnTime = (p95: number, budget: number): boolean => p95 <= ON_TIME * budget;

/** Starts at full resolution, and with the hold already elapsed. */
export function initDpr(maxDpr: number): DprState {
  const max = Math.max(DPR_MIN, maxDpr);
  return { dpr: max, maxDpr: max, highStreak: 0, lowStreak: 0, sinceChangeMs: DPR_HOLD_MS, ceiling: max, ceilingMs: 0, backoffMs: BACKOFF_MIN_MS };
}

/** The decision for one window. Never changes the ratio twice within the hold. */
export function stepDpr(s: DprState, i: DprInput): DprState {
  const ms = Math.max(i.windowMs, 0);
  const high = isOverBudget(i.windowP95, i.budget);
  const low = isOnTime(i.windowP95, i.budget);
  const ceilingMs = Math.max(s.ceilingMs - ms, 0);
  const next: DprState = {
    ...s,
    highStreak: high ? s.highStreak + 1 : 0,
    lowStreak: low ? s.lowStreak + 1 : 0,
    sinceChangeMs: s.sinceChangeMs + ms,
    ceilingMs,
    ceiling: ceilingMs > 0 ? s.ceiling : s.maxDpr,
  };
  if (next.sinceChangeMs < DPR_HOLD_MS) return next;
  if (next.highStreak >= LOWER_AFTER && s.dpr > DPR_MIN) {
    const dpr = Math.max(DPR_MIN, s.dpr - DPR_STEP);
    return {
      ...next,
      dpr,
      highStreak: 0,
      lowStreak: 0,
      sinceChangeMs: 0,
      ceiling: dpr,
      ceilingMs: s.backoffMs,
      backoffMs: Math.min(s.backoffMs * 2, BACKOFF_MAX_MS),
    };
  }
  const up = Math.min(s.maxDpr, next.ceiling, s.dpr + DPR_STEP);
  if (next.lowStreak >= RAISE_AFTER && up > s.dpr) {
    return { ...next, dpr: up, highStreak: 0, lowStreak: 0, sinceChangeMs: 0 };
  }
  return next;
}
