// Character movement. Pure: no React, no three.js scene objects.
import {
  ACCELERATION,
  AIR_CONTROL,
  DECELERATION,
  GRAVITY,
  IDLE_SPEED,
  JUMP_ENABLED,
  JUMP_SPEED,
  MAX_DT,
  MAX_GROUND_SNAP,
  MAX_SLOPE,
  MAX_STEP,
  RUN_CLIP_ABOVE,
  RUN_SPEED,
  SUBSTEP,
  TURN_RATE_FAST,
  TURN_RATE_SLOW,
  WALK_CLIP_BELOW,
  WALK_SPEED,
} from "./constants";
import { isWalkable, surfaceHeight } from "./walkable";
import { raycastBuildings } from "../world/colliders";

export type PlayerState = {
  x: number;
  y: number;
  z: number;
  /** Heading about +y; forward is (sin yaw, cos yaw). */
  yaw: number;
  /** Horizontal ground speed along the heading, m/s. */
  speed: number;
  vy: number;
  grounded: boolean;
  /** Horizontal velocity carried through the air. */
  airVx: number;
  airVz: number;
};

export type MoveInput = { forward: number; right: number; run: boolean; jump: boolean };
export const NO_INPUT: MoveInput = { forward: 0, right: 0, run: false, jump: false };

/** What happened this step, for the animation layer. */
export type StepEvents = { jumped: boolean; landed: boolean; impact: number };

export type World = {
  isWalkable(x: number, z: number): boolean;
  groundHeight(x: number, z: number): number;
  /** True when something solid (a wall, column, planter, bench) is in the way of this step. */
  blocked?(x0: number, y: number, z0: number, x1: number, z1: number): boolean;
};

/** The body's radius: how close the character gets to a wall. */
const BODY_RADIUS = 0.32;
/** Probe heights above the feet: knee (benches, planters, kerb walls) and chest (walls, rails). */
const PROBES = [0.4, 1.3];

function blockedByBuildings(x0: number, y: number, z0: number, x1: number, z1: number): boolean {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 1e-9) return false;
  const ux = dx / len;
  const uz = dz / len;
  for (const h of PROBES) {
    // Centre and both shoulders, so the body doesn't clip a column edge.
    for (const s of [0, BODY_RADIUS * 0.7, -BODY_RADIUS * 0.7]) {
      const ox = x0 - uz * s;
      const oz = z0 + ux * s;
      if (raycastBuildings(ox, y + h, oz, ux, 0, uz, len + BODY_RADIUS) < len + BODY_RADIUS) return true;
    }
  }
  return false;
}

export const realWorld: World = { isWalkable, groundHeight: surfaceHeight, blocked: blockedByBuildings };

export function createPlayer(x: number, z: number, yaw: number, world: World = realWorld): PlayerState {
  return { x, y: world.groundHeight(x, z), z, yaw, speed: 0, vy: 0, grounded: true, airVx: 0, airVz: 0 };
}

/** World direction (unit, or zero) for the held keys, relative to the camera's look yaw. */
export function moveDirection(input: MoveInput, camYaw: number): [number, number] {
  const fx = Math.sin(camYaw);
  const fz = Math.cos(camYaw);
  // Camera right is (-fz, fx) in this y-up world.
  let dx = fx * input.forward - fz * input.right;
  let dz = fz * input.forward + fx * input.right;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 0];
  dx /= len;
  dz /= len;
  return [dx, dz];
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function approach(v: number, target: number, up: number, down: number): number {
  return v < target ? Math.min(v + up, target) : Math.max(v - down, target);
}

function canStep(world: World, x0: number, z0: number, x1: number, z1: number, y: number): boolean {
  if (!world.isWalkable(x1, z1)) return false;
  if (world.blocked?.(x0, y, z0, x1, z1)) return false;
  const run = Math.hypot(x1 - x0, z1 - z0);
  if (run < 1e-9) return true;
  const rise = world.groundHeight(x1, z1) - world.groundHeight(x0, z0);
  // Kerbs and the forecourt edges are small steps: walk straight up them.
  return rise <= MAX_STEP || rise / run <= MAX_SLOPE;
}

/** Moves by (dx, dz) in small steps, sliding along blocked axes. Returns the distance covered. */
function moveHorizontal(world: World, s: PlayerState, dx: number, dz: number): number {
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-9) return 0;
  const steps = Math.max(1, Math.ceil(dist / SUBSTEP));
  const sx = dx / steps;
  const sz = dz / steps;
  const x0 = s.x;
  const z0 = s.z;
  for (let i = 0; i < steps; i++) {
    if (canStep(world, s.x, s.z, s.x + sx, s.z + sz, s.y)) {
      s.x += sx;
      s.z += sz;
    } else if (canStep(world, s.x, s.z, s.x + sx, s.z, s.y)) {
      s.x += sx;
    } else if (canStep(world, s.x, s.z, s.x, s.z + sz, s.y)) {
      s.z += sz;
    }
    if (s.grounded) {
      const g = world.groundHeight(s.x, s.z);
      if (s.y - g > MAX_GROUND_SNAP) {
        // Walked off a ledge: fall, keeping the forward momentum.
        s.grounded = false;
        s.vy = 0;
        s.airVx = Math.sin(s.yaw) * s.speed;
        s.airVz = Math.cos(s.yaw) * s.speed;
      } else {
        s.y = g;
      }
    }
  }
  return Math.hypot(s.x - x0, s.z - z0);
}

/** Advances the player by dt seconds. Mutates `s`. */
export function stepPlayer(
  s: PlayerState,
  input: MoveInput,
  rawDt: number,
  camYaw: number,
  world: World = realWorld,
): StepEvents {
  const events: StepEvents = { jumped: false, landed: false, impact: 0 };
  const dt = Math.min(Math.max(rawDt, 0), MAX_DT);
  if (dt === 0) return events;
  const [dx, dz] = moveDirection(input, camYaw);
  const moving = dx !== 0 || dz !== 0;
  const top = input.run ? RUN_SPEED : WALK_SPEED;

  if (s.grounded) {
    let target = 0;
    if (moving) {
      const diff = wrap(Math.atan2(dx, dz) - s.yaw);
      const rate = s.speed > WALK_SPEED + 0.5 ? TURN_RATE_FAST : TURN_RATE_SLOW;
      const turn = Math.sign(diff) * Math.min(Math.abs(diff), rate * dt);
      s.yaw = wrap(s.yaw + turn);
      // Slow down while pivoting hard, so a reversal is a turn rather than a moonwalk.
      const align = Math.cos(diff - turn);
      target = top * Math.min(Math.max((align + 0.3) / 1.3, 0.2), 1);
    }
    s.speed = approach(s.speed, target, ACCELERATION * dt, DECELERATION * dt);

    if (JUMP_ENABLED && input.jump) {
      s.grounded = false;
      s.vy = JUMP_SPEED;
      s.airVx = Math.sin(s.yaw) * s.speed;
      s.airVz = Math.cos(s.yaw) * s.speed;
      events.jumped = true;
    } else {
      const want = s.speed * dt;
      const got = moveHorizontal(world, s, Math.sin(s.yaw) * want, Math.cos(s.yaw) * want);
      // Pressed against a wall or the shore: the speed (and so the animation) drops to match.
      if (want > 1e-6 && got < want * 0.6) s.speed = Math.min(s.speed, got / dt);
      if (s.grounded) return events;
    }
  }

  // Airborne: carried velocity plus limited steering.
  if (moving) {
    const diff = wrap(Math.atan2(dx, dz) - s.yaw);
    s.yaw = wrap(s.yaw + Math.sign(diff) * Math.min(Math.abs(diff), TURN_RATE_FAST * 0.5 * dt));
  }
  const steer = AIR_CONTROL * Math.max(Math.hypot(s.airVx, s.airVz), WALK_SPEED);
  const vx = s.airVx + (moving ? dx * steer : 0);
  const vz = s.airVz + (moving ? dz * steer : 0);
  const x0 = s.x;
  const z0 = s.z;
  moveHorizontal(world, s, vx * dt, vz * dt);
  // Blocked mid-air: lose that part of the momentum instead of sliding along forever.
  if (Math.abs(s.x - x0) < Math.abs(vx * dt) * 0.5) s.airVx = 0;
  if (Math.abs(s.z - z0) < Math.abs(vz * dt) * 0.5) s.airVz = 0;
  s.vy -= GRAVITY * dt;
  s.y += s.vy * dt;
  const g = world.groundHeight(s.x, s.z);
  if (s.y <= g && s.vy <= 0) {
    events.landed = true;
    events.impact = -s.vy;
    s.y = g;
    s.vy = 0;
    s.grounded = true;
    s.speed = Math.hypot(s.airVx, s.airVz) * 0.7;
  }
  return events;
}

export type Locomotion = "idle" | "walk" | "run";

/** Which clip fits the current speed, with hysteresis between walk and run. */
export function locomotionFor(s: PlayerState, previous: Locomotion): Locomotion {
  if (s.speed < IDLE_SPEED) return "idle";
  if (previous === "run") return s.speed > WALK_CLIP_BELOW ? "run" : "walk";
  return s.speed > RUN_CLIP_ABOVE ? "run" : "walk";
}
