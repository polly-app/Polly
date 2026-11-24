// Reading a swipe into a bowling throw, the same for a phone and a mouse: points (screen pixels,
// y down) with times, over a box (the play area). Aim from the start-to-end direction, speed from
// the finger's last 60 ms, curve from how far the middle of the path bows off the straight line.
// `stand` is set separately, by dragging the ball before the swipe.

import { ROLL_LIMITS } from "./sim";

export type SwipePoint = { t: number; x: number; y: number };
export type Swipe = { aim: number; speed: number; curve: number };

/** Shorter than this share of the box height, or quicker than this, is not a throw. */
export const SWIPE_MIN_SHARE = 0.18;
export const SWIPE_MIN_MS = 120;
/** Finger speeds (box heights a second) for the slowest and fastest ball. */
export const FINGER_SLOW = 0.6;
export const FINGER_FAST = 4.5;
/** Screen slope (dx / dy up) that gives the widest aim. */
export const SLOPE_FULL = 0.5;
/** A bow of this share of the length is full curve. */
export const BOW_FULL = 0.22;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function readSwipe(points: readonly SwipePoint[], box: { w: number; h: number }): Swipe | null {
  if (points.length < 3 || box.h <= 0) return null;
  const a = points[0];
  const b = points[points.length - 1];
  const up = a.y - b.y;
  if (up < SWIPE_MIN_SHARE * box.h || b.t - a.t < SWIPE_MIN_MS) return null;
  const dx = b.x - a.x;
  const aim = clamp((dx / up / SLOPE_FULL) * ROLL_LIMITS.aim, -ROLL_LIMITS.aim, ROLL_LIMITS.aim);

  // Speed over the last 60 ms of the path.
  let k = points.length - 2;
  while (k > 0 && b.t - points[k].t < 60) k--;
  const p = points[k];
  const dt = Math.max(1, b.t - p.t);
  const dist = Math.sqrt((b.x - p.x) * (b.x - p.x) + (b.y - p.y) * (b.y - p.y));
  const perSec = (dist / dt) * 1000 / box.h;
  const share = clamp((perSec - FINGER_SLOW) / (FINGER_FAST - FINGER_SLOW), 0, 1);
  const speed = ROLL_LIMITS.speedMin + share * (ROLL_LIMITS.speedMax - ROLL_LIMITS.speedMin);

  // The middle of the path by length, and how far it sits off the chord (signed: + right).
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.sqrt((points[i].x - points[i - 1].x) ** 2 + (points[i].y - points[i - 1].y) ** 2);
  let walked = 0;
  let mid = points[0];
  for (let i = 1; i < points.length; i++) {
    walked += Math.sqrt((points[i].x - points[i - 1].x) ** 2 + (points[i].y - points[i - 1].y) ** 2);
    if (walked >= total / 2) {
      mid = points[i];
      break;
    }
  }
  const len = Math.sqrt(dx * dx + up * up);
  // How far the middle sits to the right of the chord, travelling along it (screen y is down, so
  // the chord is (dx, -up) and its right-hand normal is (up, dx) / len).
  const right = ((mid.x - a.x) * up + (mid.y - a.y) * dx) / len;
  // A path bowing right turns left at the end: the ball hooks left (-x). Bowing left hooks right.
  const curve = clamp(-(right / len) / BOW_FULL, -1, 1);
  return { aim: Math.round(aim * 10000) / 10000, speed: Math.round(speed * 100) / 100, curve: Math.round(curve * 1000) / 1000 };
}

/** The ball's start across the approach from a drag: `x` in the box's width, centred. */
export function standFromDrag(x: number, box: { w: number }): number {
  const share = clamp(x / Math.max(1, box.w), 0, 1) * 2 - 1;
  return Math.round(share * ROLL_LIMITS.stand * 1000) / 1000;
}
