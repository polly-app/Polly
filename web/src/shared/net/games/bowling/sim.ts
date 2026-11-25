// The bowling roll (spec game-room-server): a fixed-step simulation of the ball and the standing
// pins as discs on the lane, the same on every engine. The server runs it once to score a throw;
// clients run it again from the same input and seed to replay it.
//
// - The ball skids straight, then hooks late: its sideways pull ramps in after 55% of the length
//   and is full from 85% (curve times a friction model, a little stronger for slower balls). Its
//   centre crossing the lane edge drops it into the gutter, where it rolls on and hits nothing.
// - Ball and pins are discs: impulses with restitution 0.6 (ball to pin) and 0.5 (pin to pin),
//   each contact's normal nudged by the seed so the same pocket hit can carry or leave a pin.
//   Pins slide and slow with friction, bounce off the kickbacks, and fall into the pit.
// - A pin hit with more than `KNOCK` m/s, or pushed 5 cm off its spot, goes down: it tips over
//   (tilt 0 to 1 in a quarter second) and, lying, sweeps a wider disc, so it takes others with it.
//
// DETERMINISM: only + - * /, comparisons and Math.sqrt / abs / min / max here (a test reads this
// file and fails on anything else). No sin, cos, atan2, hypot, exp, log or pow, and no `**`.

import { makeRng } from "../rand";
import { LANE, PIN_SPOTS } from "./lane";

export type RollInput = {
  /** Where the ball is let go, metres across the approach (-0.45..0.45). */
  stand: number;
  /** Direction as a slope dx/dy (-0.12..0.12), not an angle. */
  aim: number;
  /** Ball speed at release, m/s (4..11). */
  speed: number;
  /** Hook, -1..1: + bends toward +x (the bowler's right), - toward the left. */
  curve: number;
};

export type RollResult = {
  /** Every 1/60 s: ball x, y, roll angle, then x, y, tilt for each of the ten pins. */
  frames: Float32Array;
  fps: 60;
  pins: 10;
  /** Floats per frame (3 + 3 * 10). */
  stride: 33;
  /** Per pin, the direction it fell (unit dx, dy), 0, 0 if it stayed up. */
  fallDir: Float32Array;
  /** Pins that were standing and went down (bit i is pin i + 1). */
  downMask: number;
  standingAfter: number;
  gutter: boolean;
  /** Where the ball met the first pin (x), or null if it never did. */
  hitX: number | null;
};

export const ROLL_LIMITS = { stand: 0.45, aim: 0.12, speedMin: 4, speedMax: 11, curve: 1 } as const;

const DT = 1 / 240;
const STEPS_PER_FRAME = 4;
const MAX_STEPS = 8 * 240;

const HALF = LANE.width / 2;
const WALL = HALF + LANE.gutter;
const ROW = LANE.pinSpacing * 0.8660254037844386;
const DECK_START = LANE.length - 0.6;
const PIT = LANE.length + 3 * ROW + 0.36;

const BALL_MASS = 6.8;
const PIN_MASS = 1.55;
const E_BALL_PIN = 0.6;
const E_PIN_PIN = 0.5;
const E_WALL = 0.35;
/** Sideways pull at full hook, m/s^2. */
const HOOK = 5.2;
const HOOK_START = 0.55;
/**
 * The roll was tuned on a 12 m lane. On a longer one the same aim and hook would drift farther by
 * the pins (aim with the length, hook with its square), so both are scaled back: a throw lands
 * where it would have, it just takes longer to get there.
 */
const TUNED = 12 / LANE.length;
const HOOK_FULL = 0.85;
const BALL_FRICTION = 0.12;
const PIN_FRICTION = 2.6;
const STANDING_FRICTION = 7;
/** A standing pin hit harder than this (m/s change) goes down. */
const KNOCK = 0.32;
const OFF_SPOT = 0.05;
const TIP_RATE = 4;
/** A lying pin's sweep radius. */
const LYING_RADIUS = 0.115;
/** How far (as a tangent fraction) a contact's normal can be nudged. */
const NUDGE_BALL = 0.05;
const NUDGE_PIN = 0.14;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Pin = { x: number; y: number; vx: number; vy: number; tilt: number; down: boolean; gone: boolean; present: boolean; fx: number; fy: number };

/** Clamps a throw to the allowed ranges (a bad number becomes the middle). */
export function cleanInput(i: RollInput): RollInput {
  const f = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) ? clamp(v, lo, hi) : d);
  return {
    stand: f(i.stand, -ROLL_LIMITS.stand, ROLL_LIMITS.stand, 0),
    aim: f(i.aim, -ROLL_LIMITS.aim, ROLL_LIMITS.aim, 0),
    speed: f(i.speed, ROLL_LIMITS.speedMin, ROLL_LIMITS.speedMax, 7),
    curve: f(i.curve, -ROLL_LIMITS.curve, ROLL_LIMITS.curve, 0),
  };
}

/** The hook's ramp along the lane: 0 before 55%, easing in, full from 85%. */
function hookRamp(y: number): number {
  const a = HOOK_START * LANE.length;
  const b = HOOK_FULL * LANE.length;
  if (y <= a) return 0;
  if (y >= b) return 1;
  const t = (y - a) / (b - a);
  return t * t * (3 - 2 * t);
}

export function simulate(input: RollInput, standing: number, seed: number): RollResult {
  const inp = cleanInput(input);
  const rng = makeRng(seed);
  // The lane on the day: a little more or less hook, a hair of release noise.
  const hookScale = 0.94 + rng.next() * 0.12;
  const noiseX = (rng.next() - 0.5) * 0.01;
  const noiseAim = (rng.next() - 0.5) * 0.004;

  let bx = clamp(inp.stand + noiseX, -HALF + LANE.ballRadius, HALF - LANE.ballRadius);
  let by = 0;
  const slope = (inp.aim + noiseAim) * TUNED;
  const norm = Math.sqrt(1 + slope * slope);
  let bvy = inp.speed / norm;
  let bvx = (inp.speed * slope) / norm;
  let roll = 0;
  let gutter = false;
  let gutterBall = false;
  let inPit = false;
  let hitX: number | null = null;
  // Slower balls have longer to grip: a little more hook.
  const hookGain = HOOK * TUNED * TUNED * hookScale * Math.sqrt(7 / inp.speed) * inp.curve;

  const pins: Pin[] = PIN_SPOTS.map(([x, y], i) => {
    const present = (standing & (1 << i)) !== 0;
    return { x, y, vx: 0, vy: 0, tilt: 0, down: false, gone: !present, present, fx: 0, fy: 0 };
  });

  const frames: number[] = [];
  const record = () => {
    frames.push(bx, by, roll);
    for (const p of pins) frames.push(p.x, p.y, p.present ? p.tilt : 1);
  };
  const knock = (p: Pin, dx: number, dy: number) => {
    if (p.down) return;
    p.down = true;
    const l = Math.sqrt(dx * dx + dy * dy);
    if (l > 1e-9) {
      p.fx = dx / l;
      p.fy = dy / l;
    } else p.fy = 1;
  };
  const radius = (p: Pin) => LANE.pinRadius + p.tilt * (LYING_RADIUS - LANE.pinRadius);

  record();
  let restSteps = 0;
  for (let step = 1; step <= MAX_STEPS; step++) {
    // --- ball
    if (!inPit) {
      if (!gutter) {
        const sp = Math.sqrt(bvx * bvx + bvy * bvy);
        const ax = hookGain * hookRamp(by);
        bvx += ax * DT;
        if (sp > 1e-6) {
          const slow = Math.min(sp, BALL_FRICTION * DT) / sp;
          bvx -= bvx * slow;
          bvy -= bvy * slow;
        }
        bx += bvx * DT;
        by += bvy * DT;
        roll += (sp * DT) / LANE.ballRadius;
        if (bx > HALF || bx < -HALF) {
          gutter = true;
          if (hitX === null) gutterBall = true;
          bx = bx > 0 ? HALF + LANE.gutter / 2 : -HALF - LANE.gutter / 2;
          bvx = 0;
        }
      } else {
        by += bvy * DT;
        roll += (Math.abs(bvy) * DT) / LANE.ballRadius;
      }
      if (by > PIT || (bvy < 0.3 && by > DECK_START)) inPit = true;
    }

    // --- pins move
    for (const p of pins) {
      if (p.gone) continue;
      const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      if (sp > 1e-6) {
        const slow = Math.min(sp, (p.down ? PIN_FRICTION : STANDING_FRICTION) * DT) / sp;
        p.vx -= p.vx * slow;
        p.vy -= p.vy * slow;
        p.x += p.vx * DT;
        p.y += p.vy * DT;
      }
      if (p.x > WALL - radius(p) && p.vx > 0) p.vx = -p.vx * E_WALL;
      if (p.x < -WALL + radius(p) && p.vx < 0) p.vx = -p.vx * E_WALL;
      if (p.down && p.tilt < 1) p.tilt = Math.min(1, p.tilt + TIP_RATE * DT);
      if (!p.down) {
        const i = pins.indexOf(p);
        const dx = p.x - PIN_SPOTS[i][0];
        const dy = p.y - PIN_SPOTS[i][1];
        if (dx * dx + dy * dy > OFF_SPOT * OFF_SPOT) knock(p, p.vx, p.vy);
      }
      // Off the deck into a gutter, or into the pit.
      if (Math.abs(p.x) > HALF + LANE.pinRadius) knock(p, p.vx, p.vy);
      if (p.y > PIT) {
        knock(p, p.vx, p.vy);
        p.gone = true;
        p.tilt = 1;
      }
    }

    // --- ball against pins
    if (!gutter && !inPit && by > DECK_START - 0.3) {
      for (const p of pins) {
        if (p.gone) continue;
        const dx = p.x - bx;
        const dy = p.y - by;
        const rr = LANE.ballRadius + radius(p);
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 < 1e-12) continue;
        const d = Math.sqrt(d2);
        let nx = dx / d;
        let ny = dy / d;
        const rvn = (bvx - p.vx) * nx + (bvy - p.vy) * ny;
        if (rvn > 0) {
          const k = (rng.next() - 0.5) * 2 * NUDGE_BALL;
          const mx = nx - ny * k;
          const my = ny + nx * k;
          const ml = Math.sqrt(mx * mx + my * my);
          nx = mx / ml;
          ny = my / ml;
          const rv = (bvx - p.vx) * nx + (bvy - p.vy) * ny;
          if (rv > 0) {
            const j = ((1 + E_BALL_PIN) * rv) / (1 / BALL_MASS + 1 / PIN_MASS);
            bvx -= (j / BALL_MASS) * nx;
            bvy -= (j / BALL_MASS) * ny;
            p.vx += (j / PIN_MASS) * nx;
            p.vy += (j / PIN_MASS) * ny;
            if (hitX === null) hitX = bx;
            if (j / PIN_MASS > KNOCK) knock(p, nx, ny);
          }
        }
        // Push the pin out of the ball (the ball barely notices).
        const over = rr - d;
        p.x += nx * over * 0.85;
        p.y += ny * over * 0.85;
        bx -= nx * over * 0.15;
        by -= ny * over * 0.15;
      }
    }

    // --- pins against pins
    for (let a = 0; a < pins.length; a++) {
      const p = pins[a];
      if (p.gone) continue;
      for (let b = a + 1; b < pins.length; b++) {
        const q = pins[b];
        if (q.gone) continue;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const rr = radius(p) + radius(q);
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 < 1e-12) continue;
        const d = Math.sqrt(d2);
        let nx = dx / d;
        let ny = dy / d;
        const rvn = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny;
        if (rvn > 0) {
          const k = (rng.next() - 0.5) * 2 * NUDGE_PIN;
          const mx = nx - ny * k;
          const my = ny + nx * k;
          const ml = Math.sqrt(mx * mx + my * my);
          nx = mx / ml;
          ny = my / ml;
          const rv = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny;
          if (rv > 0) {
            const j = ((1 + E_PIN_PIN) * rv) / (2 / PIN_MASS);
            p.vx -= (j / PIN_MASS) * nx;
            p.vy -= (j / PIN_MASS) * ny;
            q.vx += (j / PIN_MASS) * nx;
            q.vy += (j / PIN_MASS) * ny;
            if (j / PIN_MASS > KNOCK) {
              knock(q, nx, ny);
              knock(p, -nx, -ny);
            }
          }
        }
        const over = (rr - d) / 2;
        p.x -= nx * over;
        p.y -= ny * over;
        q.x += nx * over;
        q.y += ny * over;
      }
    }

    if (step % STEPS_PER_FRAME === 0) record();

    // Done once the ball is gone and every pin has settled.
    let moving = false;
    for (const p of pins) {
      if (p.gone) continue;
      if (p.vx * p.vx + p.vy * p.vy > 0.0004 || (p.down && p.tilt < 1)) moving = true;
    }
    if (inPit && !moving) {
      restSteps++;
      if (restSteps >= 24 && step % STEPS_PER_FRAME === 0) break;
    } else restSteps = 0;
  }

  let downMask = 0;
  const fallDir = new Float32Array(20);
  pins.forEach((p, i) => {
    if (p.present && p.down) {
      downMask |= 1 << i;
      fallDir[i * 2] = p.fx;
      fallDir[i * 2 + 1] = p.fy;
    }
  });
  return { frames: new Float32Array(frames), fps: 60, pins: 10, stride: 33, fallDir, downMask, standingAfter: standing & ~downMask & 0x3ff, gutter: gutterBall, hitX };
}

/** Number of pins in a mask. */
export function countPins(mask: number): number {
  let n = 0;
  for (let i = 0; i < 10; i++) if (mask & (1 << i)) n++;
  return n;
}

/** The ball's path (x, y per frame), for drawing and tests. */
export function ballPath(r: RollResult): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 2 < r.frames.length; i += r.stride) out.push([r.frames[i], r.frames[i + 1]]);
  return out;
}
