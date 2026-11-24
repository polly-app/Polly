// Riding the electric scooter. Pure: no React, no three.js scene objects.
//
// The scooter is a bicycle: the rear wheel rolls along the heading and the front wheel steers,
// so the heading turns at speed × tan(steer) / wheelbase about the rear axle. A standing scooter
// does not turn. Each wheel is a circle that slides along whatever it touches (slide.ts); a
// head-on stop is a hard stop, and a fast one throws the rider. The ground gates the wheels:
// small steps roll, kerbs need a hop, deep drops and the water's edge stop the scooter, and so
// do steep banks. Lean, pitch and the suspension are springs, so they lag and settle like the
// real thing.

import { type Obstacle, slideStep } from "../slide";
import { RIDE, SCOOTER } from "./rideConstants";

export type Surface = "paved" | "grass" | "sand";

export type RideWorld = {
  /** Height of whatever the wheels roll on: paving, road, sidewalk or the ground. */
  ground(x: number, z: number): number;
  /** False over water. */
  land(x: number, z: number): boolean;
  surface(x: number, z: number): Surface;
  /** Solid shapes within `range` of (x, z), feet at `y`. */
  obstacles(x: number, y: number, z: number, range: number): readonly Obstacle[];
};

export type RideInput = {
  throttle: boolean;
  brake: boolean;
  /** -1 (right) to 1 (left): the bar, relative to the scooter. */
  steer: number;
  sport: boolean;
  hop: boolean;
};

export const NO_RIDE_INPUT: RideInput = { throttle: false, brake: false, steer: 0, sport: false, hop: false };

export type RideState = {
  /** The ground point midway between the wheels. */
  x: number;
  y: number;
  z: number;
  /** Heading about +y; forward is (sin yaw, cos yaw). Increasing yaw turns left. */
  yaw: number;
  /** Along the heading, m/s; negative backing up. */
  speed: number;
  /** The bar's angle, radians, positive to the left. */
  steer: number;
  /** Turn rate of the heading, rad/s. */
  yawRate: number;
  /** Roll, radians, positive leaning left; and its rate. */
  lean: number;
  leanVel: number;
  /** Nose-up pitch of the deck, radians; and its rate. */
  pitch: number;
  pitchVel: number;
  /** Suspension: the body's offset above its rest height, metres; and its rate. */
  susp: number;
  suspVel: number;
  grounded: boolean;
  vy: number;
  /** 0..1 how hard the brakes are on (eased), and the last longitudinal acceleration, m/s². */
  brakeHold: number;
  accel: number;
  /** Wheel spin angles, radians. */
  wheelF: number;
  wheelR: number;
  /** Ground actually covered per second in the last step. */
  moved: number;
};

/** What happened this step, for the rider's body and the camera. */
export type RideEvents = {
  /** 0..1, a knock through the scooter (kerb, landing, hit). */
  jolt: number;
  landed: boolean;
  impact: number;
  /** Hit something head-on fast enough to throw the rider. */
  crashed: boolean;
  braking: boolean;
};

export function createRide(x: number, z: number, yaw: number, world: RideWorld): RideState {
  const s: RideState = {
    x, y: 0, z, yaw, speed: 0, steer: 0, yawRate: 0, lean: 0, leanVel: 0, pitch: 0, pitchVel: 0,
    susp: 0, suspVel: 0, grounded: true, vy: 0, brakeHold: 0, accel: 0, wheelF: 0, wheelR: 0, moved: 0,
  };
  const [gf, gr] = wheelGrounds(s, world);
  s.y = (gf + gr) / 2;
  s.pitch = Math.atan2(gf - gr, SCOOTER.wheelbase);
  return s;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const approach = (v: number, target: number, step: number) => (v < target ? Math.min(v + step, target) : Math.max(v - step, target));

/** The widest the bar may turn at this speed: the bar's full lock when slow, then whatever gives
 * the tightest turn for the speed (`RIDE.turnK`), which opens up as it goes faster. */
export function maxSteerAt(speed: number): number {
  const v = Math.abs(speed);
  if (v < 1e-3) return RIDE.maxSteer;
  const radius = RIDE.turnK * v ** 1.5;
  return clamp(Math.atan(SCOOTER.wheelbase / radius), RIDE.minSteer, RIDE.maxSteer);
}

/** The lean into a turn at this speed and turn rate: it grows with the turn's sideways pull and
 * levels off smoothly at `RIDE.maxLean`. */
export function leanFor(speed: number, yawRate: number): number {
  return RIDE.maxLean * Math.tanh((speed * yawRate) / RIDE.leanGrip);
}

/** Top speed on this surface. */
export function topSpeedOn(surface: Surface, sport: boolean): number {
  const top = sport ? RIDE.sportSpeed : RIDE.topSpeed;
  return surface === "paved" ? top : surface === "grass" ? top * RIDE.grassTop : top * RIDE.sandTop;
}

/** World positions of the front and rear axles (on the ground plane). */
export function axles(x: number, z: number, yaw: number): [number, number, number, number] {
  const h = SCOOTER.wheelbase / 2;
  const fx = Math.sin(yaw) * h;
  const fz = Math.cos(yaw) * h;
  return [x + fx, z + fz, x - fx, z - fz];
}

function wheelGrounds(s: { x: number; z: number; yaw: number }, world: RideWorld): [number, number] {
  const [fx, fz, rx, rz] = axles(s.x, s.z, s.yaw);
  return [world.ground(fx, fz), world.ground(rx, rz)];
}

/**
 * How far the scooter can still roll before the water or a drop it can't ride off (metres;
 * Infinity when clear for the whole look-ahead). It follows the curve the bar is set to, so
 * turning away from the shore frees it, and checks the leading wheel along that curve.
 */
export function clearAhead(s: RideState, world: RideWorld, dir: 1 | -1, steer = s.steer): number {
  const [fx, fz, rx, rz] = axles(s.x, s.z, s.yaw);
  // The rear axle runs along the curve; the heading turns `curve` radians per metre.
  const curve = Math.tan(steer) / SCOOTER.wheelbase;
  let ax = rx;
  let az = rz;
  let h = s.yaw;
  let prev = world.ground(dir > 0 ? fx : rx, dir > 0 ? fz : rz);
  const step = 0.25;
  for (let d = step; d <= RIDE.waterLook; d += step) {
    const mid = h + (curve * step * dir) / 2;
    ax += Math.sin(mid) * step * dir;
    az += Math.cos(mid) * step * dir;
    h += curve * step * dir;
    const px = dir > 0 ? ax + Math.sin(h) * SCOOTER.wheelbase : ax;
    const pz = dir > 0 ? az + Math.cos(h) * SCOOTER.wheelbase : az;
    if (!world.land(px, pz)) return d - step;
    const g = world.ground(px, pz);
    if (prev - g > RIDE.maxDrop) return d - step;
    prev = g;
  }
  return Infinity;
}

const pos = { x: 0, z: 0 };
const mv = { x: 0, z: 0 };

type Ground = { gf: number; gr: number };

/**
 * Can the wheels go from (gf0, gr0) to the ground at the candidate pose? `lead` is the wheel in
 * the direction of travel (front going forward). Returns the jolt (0..1) if so, or -1 if the
 * ground refuses it (a wall for the scooter).
 */
function groundAllows(s: RideState, world: RideWorld, nx: number, nz: number, nyaw: number, from: Ground, to: Ground, forward: boolean): number {
  const [fx, fz, rx, rz] = axles(nx, nz, nyaw);
  if (!world.land(fx, fz) || !world.land(rx, rz)) return -1;
  const lead = forward ? to.gf - from.gf : to.gr - from.gr;
  const trail = forward ? to.gr - from.gr : to.gf - from.gf;
  if (s.grounded) {
    // The leading wheel rolls up small steps; a kerb needs a hop. The trailing wheel follows a
    // wheel that is already up (it bumps up after it).
    if (lead > RIDE.rollStep) return -1;
    if (trail > RIDE.hopStep) return -1;
    if (-lead > RIDE.maxDrop || -trail > RIDE.maxDrop) return -1;
  } else {
    // In the air, a wheel must clear whatever it moves over, near enough: a wheel that comes
    // down on a kerb's edge bumps up onto it.
    const reach = s.y + 0.03 + RIDE.rollStep;
    if (to.gf > reach && to.gf > from.gf + 1e-3) return -1;
    if (to.gr > reach && to.gr > from.gr + 1e-3) return -1;
  }
  // Banks: off the paving, the ground's own slope along the heading.
  const lx = forward ? fx : rx;
  const lz = forward ? fz : rz;
  if (world.surface(lx, lz) !== "paved") {
    const dx = Math.sin(nyaw) * 0.4;
    const dz = Math.cos(nyaw) * 0.4;
    const slope = Math.abs(world.ground(lx + dx, lz + dz) - world.ground(lx - dx, lz - dz)) / 0.8;
    if (slope > RIDE.maxSlope) return -1;
  }
  const up = Math.max(lead, trail, 0);
  return up > 0.01 ? clamp(up / RIDE.hopStep, 0, 1) : 0;
}

/** Advances the scooter by dt seconds. Mutates `s`. */
export function stepRide(s: RideState, input: RideInput, rawDt: number, world: RideWorld): RideEvents {
  const ev: RideEvents = { jolt: 0, landed: false, impact: 0, crashed: false, braking: false };
  const dt = clamp(rawDt, 0, RIDE.maxDt);
  if (dt === 0) return ev;
  const [fx, fz] = axles(s.x, s.z, s.yaw);
  const surface = world.surface(fx, fz);
  const top = topSpeedOn(surface, input.sport);

  // --- Bar -----------------------------------------------------------------------------------
  const limit = maxSteerAt(s.speed);
  const want = clamp(input.steer, -1, 1) * limit;
  const rate = Math.abs(input.steer) > 0.01 ? RIDE.steerRate : RIDE.steerReturn;
  s.steer = clamp(approach(s.steer, want, rate * dt), -limit, limit);

  // --- Speed ---------------------------------------------------------------------------------
  const v0 = s.speed;
  let a = 0;
  const forwardish = s.speed > 0.05;
  const braking = input.brake && s.speed > 0.05;
  s.brakeHold = approach(s.brakeHold, braking ? 1 : 0, dt / (braking ? RIDE.brakeRise : RIDE.brakeRelease));
  if (s.grounded) {
    // Throttle: also drives straight out of backing up, never waits for it to roll to a stop.
    if (input.throttle) {
      const k = Math.max(0, 1 - (s.speed / top) ** 6);
      a += (input.sport ? RIDE.sportAccel : RIDE.accel) * k;
    }
    if (s.brakeHold > 0) a -= RIDE.brake * s.brakeHold;
    // Coasting: rolling resistance, the motor's gentle braking with the throttle off, air.
    const coast = RIDE.rolling + (input.throttle ? 0 : RIDE.regen) + RIDE.airDrag * s.speed * s.speed;
    const extra = surface === "grass" ? RIDE.grassDrag : surface === "sand" ? RIDE.sandDrag : 0;
    const resist = coast + extra + (s.speed > top ? (s.speed - top) * 2 : 0);
    // Slope: gravity along the heading.
    const [gf, gr] = wheelGrounds(s, world);
    const grade = (gf - gr) / SCOOTER.wheelbase;
    a -= RIDE.g * grade;
    s.speed += a * dt;
    // Losses only ever slow the scooter toward zero, never push it the other way.
    if (s.speed > 0) s.speed = Math.max(0, s.speed - resist * dt);
    else if (s.speed < 0) s.speed = Math.min(0, s.speed + resist * dt);
    // Backing up: brake held at a standstill.
    if (input.brake && !input.throttle && s.speed <= 0.05) s.speed = approach(s.speed, -RIDE.reverseSpeed, RIDE.reverseAccel * dt);
    s.speed = Math.min(s.speed, (input.sport ? RIDE.sportSpeed : RIDE.topSpeed) + RIDE.overspeed);
  }
  // The water's edge and deep drops ahead: ease to a stop before them, as if braking.
  if (s.speed > 0.05) {
    const room = clearAhead(s, world, 1) - RIDE.waterStop;
    if (Number.isFinite(room)) {
      const cap = Math.sqrt(2 * RIDE.brake * Math.max(room, 0));
      if (s.speed > cap) {
        s.speed = Math.max(cap, s.speed - RIDE.brake * 1.4 * dt);
        s.brakeHold = Math.max(s.brakeHold, 0.8);
        ev.braking = true;
      }
    }
  }
  s.accel = (s.speed - v0) / dt;
  ev.braking ||= braking && forwardish;

  // --- Hop -----------------------------------------------------------------------------------
  if (input.hop && s.grounded) {
    s.grounded = false;
    s.vy = Math.sqrt(2 * RIDE.fallGravity * RIDE.hopHeight);
    s.suspVel -= 0.8;
  }

  // --- Move ----------------------------------------------------------------------------------
  const dist = Math.abs(s.speed) * dt;
  const radius = SCOOTER.bodyRadius;
  const obstacles = world.obstacles(s.x, s.y, s.z, SCOOTER.wheelbase / 2 + dist + radius + 0.25);
  const steps = Math.max(1, Math.ceil(dist / RIDE.substep));
  const h = dt / steps;
  const x0 = s.x;
  const z0 = s.z;
  /** Cosine between the heading and the first surface met (1 head-on), or -1 for none; or 1 for a wall of ground. */
  let contact = -1;
  for (let i = 0; i < steps; i++) {
    const v = s.speed;
    const yawRate = s.grounded ? (v * Math.tan(s.steer)) / SCOOTER.wheelbase : 0;
    const [ffx, ffz, rx, rz] = axles(s.x, s.z, s.yaw);
    // The rear axle rolls along the heading; the heading turns about it.
    const nyaw = wrap(s.yaw + yawRate * h);
    const mid = s.yaw + (yawRate * h) / 2;
    const nrx = rx + Math.sin(mid) * v * h;
    const nrz = rz + Math.cos(mid) * v * h;
    const half = SCOOTER.wheelbase / 2;
    const nfx = nrx + Math.sin(nyaw) * 2 * half;
    const nfz = nrz + Math.cos(nyaw) * 2 * half;
    // Each wheel slides along what it touches.
    let tfx = nfx;
    let tfz = nfz;
    let trx = nrx;
    let trz = nrz;
    if (obstacles.length) {
      pos.x = ffx; pos.z = ffz; mv.x = nfx - ffx; mv.z = nfz - ffz;
      const f = slideStep(pos, mv, radius, obstacles);
      pos.x = rx; pos.z = rz; mv.x = nrx - rx; mv.z = nrz - rz;
      const r = slideStep(pos, mv, radius, obstacles);
      tfx = f.x; tfz = f.z; trx = r.x; trz = r.z;
    }
    let cx = (tfx + trx) / 2;
    let cz = (tfz + trz) / 2;
    let cyaw = nyaw;
    const lx = tfx - trx;
    const lz = tfz - trz;
    if (Math.hypot(lx, lz) > SCOOTER.wheelbase * 0.5) cyaw = Math.atan2(lx, lz);
    // How much of the step was made along the heading.
    const want = v * h;
    const fwdX = Math.sin(mid);
    const fwdZ = Math.cos(mid);
    // The leading wheel's lost motion points into whatever it met.
    const lostX = v >= 0 ? nfx - tfx : nrx - trx;
    const lostZ = v >= 0 ? nfz - tfz : nrz - trz;
    const lost = Math.hypot(lostX, lostZ);
    if (contact < 0 && Math.abs(want) > 1e-9 && lost > Math.abs(want) * 0.02) {
      contact = Math.abs((lostX * fwdX + lostZ * fwdZ) / lost);
    }
    const from: Ground = (() => {
      const [a1, a2] = wheelGrounds(s, world);
      return { gf: a1, gr: a2 };
    })();
    const [cfx, cfz, crx, crz] = axles(cx, cz, cyaw);
    const to: Ground = { gf: world.ground(cfx, cfz), gr: world.ground(crx, crz) };
    const jolt = groundAllows(s, world, cx, cz, cyaw, from, to, v >= 0);
    if (jolt < 0) {
      // The ground is a wall here: stay put.
      cx = s.x;
      cz = s.z;
      cyaw = s.yaw;
      contact = 1;
    } else if (jolt > 0) {
      ev.jolt = Math.max(ev.jolt, jolt * 0.6);
      const up = Math.max(to.gf - from.gf, to.gr - from.gr, 0);
      s.suspVel += up * 14;
      // Bumping up a kerb costs speed, more for a taller one.
      if (s.grounded) s.speed *= 1 - RIDE.kerbLoss * clamp(up / RIDE.rollStep, 0, 1);
    }
    s.x = cx;
    s.z = cz;
    s.yaw = cyaw;
    s.yawRate = yawRate;
    if (s.grounded) {
      const g = (to.gf + to.gr) / 2;
      if (jolt >= 0 && s.y - g > RIDE.ledge) {
        // Rode off a ledge: fall, keeping the speed.
        s.grounded = false;
        s.vy = 0;
      } else if (jolt >= 0) {
        s.y = g;
      }
    }
  }
  // Against something solid (or a wall of ground): the part of the speed into it is lost, the
  // part along it kept. Near head-on is a dead stop.
  let hit = 0;
  if (contact >= 0) {
    const v = Math.abs(s.speed);
    hit = v * contact;
    const keep = contact > 0.94 ? 0 : Math.sqrt(Math.max(0, 1 - contact * contact));
    s.speed *= keep;
    if (keep === 0) s.yawRate = 0;
  }
  if (hit > RIDE.jolt) ev.jolt = Math.max(ev.jolt, clamp(hit / RIDE.throwOff, 0.3, 1));
  if (hit > RIDE.throwOff) ev.crashed = true;
  s.moved = Math.hypot(s.x - x0, s.z - z0) / dt;

  // --- Air -----------------------------------------------------------------------------------
  const [gf, gr] = wheelGrounds(s, world);
  if (!s.grounded) {
    s.vy -= RIDE.fallGravity * dt;
    s.y += s.vy * dt;
    const g = (gf + gr) / 2;
    if (s.y <= g && s.vy <= 0) {
      ev.landed = true;
      ev.impact = -s.vy;
      ev.jolt = Math.max(ev.jolt, clamp(-s.vy / 6, 0.15, 1));
      s.suspVel -= -s.vy * 0.5;
      s.y = g;
      s.vy = 0;
      s.grounded = true;
    }
  }

  // --- Body: lean, pitch, suspension, wheels ------------------------------------------------
  const leanTarget = s.grounded ? leanFor(s.speed, s.yawRate) : s.lean * 0.98;
  const w = RIDE.leanFreq;
  s.leanVel += (w * w * (leanTarget - s.lean) - 2 * RIDE.leanDamping * w * s.leanVel) * dt;
  s.lean = clamp(s.lean + s.leanVel * dt, -RIDE.maxLean * 1.1, RIDE.maxLean * 1.1);

  const groundPitch = Math.atan2(gf - gr, SCOOTER.wheelbase);
  const dive = s.grounded ? -Math.max(-s.accel, 0) * RIDE.dive + Math.max(s.accel, 0) * RIDE.squat : 0;
  const pitchTarget = (s.grounded ? groundPitch : s.pitch) + dive;
  const wp = 14;
  s.pitchVel += (wp * wp * (pitchTarget - s.pitch) - 2 * 0.7 * wp * s.pitchVel) * dt;
  s.pitch += s.pitchVel * dt;

  const ws = RIDE.suspFreq;
  s.suspVel += (-ws * ws * s.susp - 2 * RIDE.suspDamping * ws * s.suspVel) * dt;
  s.susp = clamp(s.susp + s.suspVel * dt, -RIDE.suspTravel, RIDE.suspTravel);

  const roll = s.speed * dt;
  s.wheelF += roll / SCOOTER.frontRadius;
  s.wheelR += roll / SCOOTER.rearRadius;
  return ev;
}
