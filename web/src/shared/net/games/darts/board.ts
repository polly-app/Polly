// A regulation dartboard: where a dart scores, and where a throw lands. Board frame: metres from
// the bull, +x right, +y up, 20 at the top. Only the server scores (atan2 is fine here: clients
// show the server's result and never score themselves).

import type { Rng } from "../rand";

export const BOARD = {
  bull: 0.00635,
  outerBull: 0.0159,
  trebleIn: 0.099,
  trebleOut: 0.107,
  doubleIn: 0.162,
  doubleOut: 0.17,
} as const;

/** Clockwise from the top. */
export const SEGMENTS: readonly number[] = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

export type Hit = { points: number; mult: 0 | 1 | 2 | 3; seg: number; label: string };

export const MISS: Hit = { points: 0, mult: 0, seg: 0, label: "MISS" };

export function scoreAt(x: number, y: number): Hit {
  const r = Math.sqrt(x * x + y * y);
  if (r <= BOARD.bull) return { points: 50, mult: 2, seg: 25, label: "BULL" };
  if (r <= BOARD.outerBull) return { points: 25, mult: 1, seg: 25, label: "25" };
  if (r > BOARD.doubleOut) return MISS;
  // Degrees clockwise from straight up.
  let deg = (Math.atan2(x, y) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  const seg = SEGMENTS[Math.floor(((deg + 9) % 360) / 18) % 20];
  if (r >= BOARD.trebleIn && r <= BOARD.trebleOut) return { points: seg * 3, mult: 3, seg, label: `T${seg}` };
  if (r >= BOARD.doubleIn) return { points: seg * 2, mult: 2, seg, label: `D${seg}` };
  return { points: seg, mult: 1, seg, label: String(seg) };
}

/** Where a segment's centre is (for aim helpers and tests): `ring` 1 single, 2 double, 3 treble. */
export function segmentCentre(seg: number, ring: 1 | 2 | 3): [number, number] {
  const i = SEGMENTS.indexOf(seg);
  const r = ring === 3 ? (BOARD.trebleIn + BOARD.trebleOut) / 2 : ring === 2 ? (BOARD.doubleIn + BOARD.doubleOut) / 2 : 0.135;
  const a = (i * 18 * Math.PI) / 180;
  return [r * Math.sin(a), r * Math.cos(a)];
}

export const AIM_LIMIT = 0.25;
/** A clean throw: no drop, no rise. */
export const CLEAN_POWER = 0.62;

/**
 * Where a dart lands from its aim point, power (0..1) and wobble (0..1). Weak throws drop (up to
 * 12 cm at 0.2), strong ones fly high (up to 10 cm at 1.0), and wobble widens a seeded spread.
 */
export function land(aim: [number, number], power: number, wobble: number, rng: Rng): [number, number] {
  let [x, y] = aim;
  const r = Math.sqrt(x * x + y * y);
  if (r > AIM_LIMIT) {
    x = (x / r) * AIM_LIMIT;
    y = (y / r) * AIM_LIMIT;
  }
  const p = Math.min(1, Math.max(0, power));
  if (p < CLEAN_POWER) y -= 0.12 * Math.min(1, (CLEAN_POWER - p) / (CLEAN_POWER - 0.2));
  else y += 0.1 * ((p - CLEAN_POWER) / (1 - CLEAN_POWER));
  const sigma = 0.006 + 0.05 * Math.min(1, Math.max(0, wobble));
  x += rng.normal() * sigma;
  y += rng.normal() * sigma;
  return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000];
}
