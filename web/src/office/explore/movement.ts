// Character movement. Pure: no React, no three.js scene objects.
import {
  ACCELERATION,
  AIR_CONTROL,
  BODY_RADIUS,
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
import { outdoorObstacles } from "./outdoorObstacles";
import { type Obstacle, slideStep } from "./slide";
import { onLand, surfaceHeight } from "./walkable";
import { raycastBuildings } from "../world/colliders";

export type PlayerState = {
  x: number;
  y: number;
  z: number;
  /** Heading about +y; forward is (sin yaw, cos yaw). */
  yaw: number;
  /** Horizontal ground speed along the heading, m/s: what the legs are asked for. */
  speed: number;
  vy: number;
  grounded: boolean;
  /** Horizontal velocity carried through the air. */
  airVx: number;
  airVz: number;
  /** Horizontal distance actually covered per second in the last step (less than `speed` against a wall). */
  moved: number;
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
  /**
   * Solid shapes the body could touch within `range` of (x, z), feet at `y`. A world that has
   * them slides the body along them at `radius`; `isWalkable` then only gates what they don't
   * cover (water, the edge of the floor).
   */
  obstacles?(x: number, y: number, z: number, range: number): readonly Obstacle[];
  /** Body radius for `obstacles`. Defaults to BODY_RADIUS. */
  radius?: number;
};

/** Extra reach when gathering obstacles, beyond the move and the body. */
const GATHER_MARGIN = 0.25;

/**
 * The island: water and slopes gate the ground; towers (their footprints) and every collider
 * mesh (walls, columns, planters, benches, found by ray fans) are slide obstacles.
 */
export const realWorld: World = {
  isWalkable: onLand,
  groundHeight: surfaceHeight,
  obstacles: (x, y, z, range) => outdoorObstacles(x, y, z, range, raycastBuildings),
  radius: BODY_RADIUS,
};

export function createPlayer(x: number, z: number, yaw: number, world: World = realWorld): PlayerState {
  return { x, y: world.groundHeight(x, z), z, yaw, speed: 0, vy: 0, grounded: true, airVx: 0, airVz: 0, moved: 0 };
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

const here = { x: 0, z: 0 };
const part = { x: 0, z: 0 };

/**
 * One substep of (sx, sz). With obstacles: slide along them, then check the ground (water,
 * slopes); if the ground refuses the slid move, try its x and z parts alone. Without (a world
 * with only `isWalkable`): the full step, else x alone, else z alone.
 */
function substep(world: World, s: PlayerState, sx: number, sz: number, obstacles: readonly Obstacle[] | null, radius: number): void {
  if (!obstacles) {
    if (canStep(world, s.x, s.z, s.x + sx, s.z + sz, s.y)) {
      s.x += sx;
      s.z += sz;
    } else if (canStep(world, s.x, s.z, s.x + sx, s.z, s.y)) {
      s.x += sx;
    } else if (canStep(world, s.x, s.z, s.x, s.z + sz, s.y)) {
      s.z += sz;
    }
    return;
  }
  here.x = s.x;
  here.z = s.z;
  part.x = sx;
  part.z = sz;
  const to = slideStep(here, part, radius, obstacles);
  if (canStep(world, s.x, s.z, to.x, to.z, s.y)) {
    s.x = to.x;
    s.z = to.z;
    return;
  }
  // The ground said no (the shore, a steep bank): keep whichever axis of the slide it allows.
  const mx = to.x - s.x;
  const mz = to.z - s.z;
  for (const [ax, az] of [[mx, 0], [0, mz]] as const) {
    if (Math.abs(ax) + Math.abs(az) < 1e-9) continue;
    part.x = ax;
    part.z = az;
    const alt = slideStep(here, part, radius, obstacles);
    if (canStep(world, s.x, s.z, alt.x, alt.z, s.y)) {
      s.x = alt.x;
      s.z = alt.z;
      return;
    }
  }
}

/** Moves by (dx, dz) in small steps, sliding along whatever is in the way. Returns the distance covered. */
function moveHorizontal(world: World, s: PlayerState, dx: number, dz: number): number {
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-9) return 0;
  const radius = world.radius ?? BODY_RADIUS;
  // Gathered once per move: everything within reach of the whole path.
  const obstacles = world.obstacles ? world.obstacles(s.x, s.y, s.z, dist + radius + GATHER_MARGIN) : null;
  const steps = Math.max(1, Math.ceil(dist / SUBSTEP));
  const sx = dx / steps;
  const sz = dz / steps;
  const x0 = s.x;
  const z0 = s.z;
  for (let i = 0; i < steps; i++) {
    substep(world, s, sx, sz, obstacles, radius);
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
      s.moved = got / dt;
      // Pushing straight into a wall: the legs stop too, so turning away starts from a standstill.
      // Sliding along it at an angle keeps the speed asked for (the slide itself is slower).
      if (want > 1e-6 && got < want * 0.1) s.speed = Math.min(s.speed, got / dt);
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
  s.moved = Math.hypot(s.x - x0, s.z - z0) / dt;
  // Blocked mid-air: lose the momentum into the wall, keep the part along it.
  const lostX = vx * dt - (s.x - x0);
  const lostZ = vz * dt - (s.z - z0);
  const lost = Math.hypot(lostX, lostZ);
  if (lost > Math.hypot(vx, vz) * dt * 0.05) {
    const nx = lostX / lost;
    const nz = lostZ / lost;
    const into = s.airVx * nx + s.airVz * nz;
    if (into > 0) {
      s.airVx -= nx * into;
      s.airVz -= nz * into;
    }
  }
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

/** Which clip fits the current speed (what the body actually covers), with hysteresis between walk and run. */
export function locomotionFor(s: PlayerState, previous: Locomotion): Locomotion {
  const v = Math.min(s.speed, s.moved);
  if (v < IDLE_SPEED) return "idle";
  if (previous === "run") return v > WALK_CLIP_BELOW ? "run" : "walk";
  return v > RUN_CLIP_ABOVE ? "run" : "walk";
}
