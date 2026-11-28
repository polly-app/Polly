// Getting on, riding and getting off the scooter. The Explorer calls `rideControl.frame` once a
// frame before it moves the player; while this owns the body (on the scooter, or stepping on or
// off it) the Explorer leaves the body's position and the physics to it.
//
// Phases:
//   walk       on foot; F near a scooter (yours, or any in the dock) starts the approach
//   approach   a short walk to the scooter's side, then mount (or pick up, if it's lying down)
//   mount      ~1.1 s: hands to the grips, stand up, one foot onto the deck, then the other
//   ride       the scooter's physics (ridePhysics.ts); F brakes to a stop and gets off
//   dismount   ~0.9 s: a foot down at the side, step off, stand down, let go
//   pickup     ~0.6 s: stand a fallen scooter back up
// A hard head-on hit throws the rider: they stumble off forward and the scooter falls over.

import { useSyncExternalStore } from "react";
import { type Group, Euler, MathUtils, Quaternion, Vector3 } from "three";
import type { ClipName } from "../../characters/catalog";
import type { Motion } from "../../characters/pose";
import { createRiderPose, type RiderPose } from "../../characters/riderIk";
import { interiorSession } from "../../interior/interiorStore";
import { raycastBuildings } from "../../world/colliders";
import { BODY_RADIUS } from "../constants";
import type { MoveInput, PlayerState } from "../movement";
import { outdoorObstacles } from "../outdoorObstacles";
import { clearance } from "../slide";
import { isWalkable, surfaceHeight } from "../walkable";
import { DISMOUNT_SPEED, DISMOUNT_TIME, MOUNT_TIME, PICKUP_TIME, RIDE_CAMERA, RIDE_REACH, SCOOTER } from "./rideConstants";
import { createRide, type RideInput, type RideState, stepRide } from "./ridePhysics";
import { islandRideWorld } from "./rideWorld";
import { bayOfMine, dockBays, mine, mineSync, type ScooterPose, scooterPose, settle } from "./scooterState";

export type Phase = "walk" | "approach" | "mount" | "ride" | "dismount" | "pickup";
export type RideHint = "ride" | "pickup" | "off" | null;

/** What the frame did, for the Explorer. */
export type RideFrame = {
  /** The body's position, rotation and physics are this controller's this frame. */
  owns: boolean;
  /** Keyboard input must not move the walker (walking up to the scooter, picking it up). */
  holdInput: boolean;
  clip: ClipName | null;
  /** 0..1 knock for the camera. */
  shake: number;
  /** Ground speed of the scooter, m/s (for the camera's field of view and follow). */
  speed: number;
  /** On the scooter (mounting, riding or getting off). */
  riding: boolean;
  /** Thrown off this frame: the walker stumbles on at this speed. */
  thrown: number;
  /** 0..1 a squat the body holds (picking the scooter up). */
  crouch: number;
};

type Ctx = {
  s: PlayerState;
  m: Motion;
  g: Group | null;
  input: MoveInput;
  jump: boolean;
  /** Explore mode, camera landed, not locked, no intro. */
  exploring: boolean;
  /** Something else is moving the player (a placement, a scripted walk, a seat): get off now. */
  taken: boolean;
  /** Asks the Explorer for a scripted walk to a point (its glide). */
  glide: (x: number, z: number, yaw: number, duration: number) => void;
  /** Sets or clears the follow camera's riding distance and pitch. */
  view: (on: boolean) => void;
};

// --- Hint store (the HUD) ------------------------------------------------------------------
let hint: RideHint = null;
const listeners = new Set<() => void>();
function setHint(h: RideHint) {
  if (h === hint) return;
  hint = h;
  listeners.forEach((l) => l());
}
export const rideHintStore = {
  get: () => hint,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
export const useRideHint = () => useSyncExternalStore(rideHintStore.subscribe, rideHintStore.get);

// --- State -----------------------------------------------------------------------------------
/** Where the rider stands on the deck, scooter frame: back from the stem, so the arms reach
 * forward to the bar and the chest stays clear of it however hard it pulls away. */
const RIDER_Z = -0.12;
const DECK_FEET: [Vector3, Vector3] = [new Vector3(0.075, SCOOTER.deck, 0.06), new Vector3(-0.07, SCOOTER.deck, -0.29)];
/** The back foot turns out to the right. */
const FOOT_YAW: [number, number] = [0.05, -0.5];
/** The steering axis and its pivot, from the model (prep_scooter.py). */
const STEER_AXIS = new Vector3(0, 0.94884, -0.31575).normalize();
const STEER_PIVOT = new Vector3(0, 0.126, 0.454);
/** The left wrist on its grip, from the pivot: the rubber runs 0.15 to 0.26 m out at the bar's
 * height (1.034, 0.24 m back); the wrist sits over its middle, a little up and behind the bar, so
 * the hand wraps over and round it. */
const GRIP = new Vector3(0.2, 1.034 + 0.04, -0.24 - 0.07);
/** Standing beside the scooter to get on, scooter frame (times the side). */
const SIDE_X = 0.5;
/** The bar is drawn (and held) turned at most this far: at the physics' full lock (55°, crawling)
 * the inside grip would come back against the chest. */
const BAR_SHOWN = MathUtils.degToRad(40);
const shownBar = (steer: number) => MathUtils.clamp(steer, -BAR_SHOWN, BAR_SHOWN);

const st = {
  phase: "walk" as Phase,
  t: 0,
  /** +1 getting on from (or off to) the scooter's left, -1 its right. */
  side: 1,
  approachFor: 0,
  next: "mount" as "mount" | "pickup",
  ride: null as RideState | null,
  stopping: false,
  pendingF: false,
  stillFor: 0,
  footDown: 0,
  paddle: 0,
  knees: 0,
  kneesVel: 0,
  shake: 0,
  /** A scooter falling over after a crash: its skid speed. */
  skid: 0,
  falling: false,
};
const rider: RiderPose = createRiderPose();

/** Someone pressed F (the window key handler). */
export function pressRideKey(): boolean {
  if (st.phase === "ride" || hint) {
    st.pendingF = true;
    return true;
  }
  return false;
}

/** On the scooter, or stepping on or off it. */
export const isRiding = () => st.phase === "mount" || st.phase === "ride" || st.phase === "dismount";
export const ridePhase = () => st.phase;
/** The scooter being ridden, for others (multiplayer) and the map. */
export const rideState = () => st.ride;

// --- Geometry helpers ------------------------------------------------------------------------
const q = new Quaternion();
const e = new Euler(0, 0, 0, "YXZ");
const tmp = new Vector3();
const tmp2 = new Vector3();
const offset = new Vector3();

const smooth = (a: number, b: number, t: number) => MathUtils.smoothstep(t, a, b);
const lerp = MathUtils.lerp;

/** The scooter's rotation: yaw, then nose-up pitch, then left lean. */
function scooterQuat(p: ScooterPose, lean: number, out: Quaternion) {
  e.set(-p.pitch, p.yaw, -lean, "YXZ");
  return out.setFromEuler(e);
}

/** A grip (0 left, 1 right) in the scooter's frame, with the bar turned by `steer`. */
function grip(i: number, steer: number, out: Vector3) {
  out.copy(GRIP);
  if (i === 1) out.x = -out.x;
  return out.applyAxisAngle(STEER_AXIS, steer).add(STEER_PIVOT);
}

/** Puts the body's frame at `S` (scooter frame) on the scooter, and returns its world yaw. */
function placeBody(g: Group | null, s: PlayerState, p: ScooterPose, lean: number, S: Vector3) {
  scooterQuat(p, lean, q);
  // On the deck, which rides the suspension in the scooter's own frame (Scooters.tsx).
  offset.copy(S);
  offset.y += p.susp * SCOOTER.deckLift;
  offset.applyQuaternion(q);
  const x = p.x + offset.x;
  const y = p.y + offset.y;
  const z = p.z + offset.z;
  if (g) {
    g.position.set(x, y, z);
    g.quaternion.copy(q);
  }
  s.x = x;
  s.z = z;
  s.y = y;
  s.yaw = p.yaw;
}

/** World point of a scooter-frame point (no lean). */
function worldOf(p: ScooterPose, local: Vector3, out: Vector3) {
  e.set(0, p.yaw, 0, "YXZ");
  q.setFromEuler(e);
  return out.copy(local).applyQuaternion(q).add(tmp2.set(p.x, p.y, p.z));
}

/** Room for a body to stand at (x, z), outdoors. */
function standable(x: number, z: number): boolean {
  if (!isWalkable(x, z)) return false;
  const obstacles = outdoorObstacles(x, surfaceHeight(x, z), z, 1, raycastBuildings);
  return clearance(x, z, BODY_RADIUS, obstacles) >= 0;
}

function sideSpot(p: ScooterPose, side: number, out: Vector3) {
  return worldOf(p, tmp.set(side * SIDE_X, 0, RIDER_Z + 0.05), out);
}

// --- The rider's pose ------------------------------------------------------------------------
const S = new Vector3();
const footFrom: [Vector3, Vector3] = [new Vector3(), new Vector3()];
const footTo: [Vector3, Vector3] = [new Vector3(), new Vector3()];

/** Writes the rider pose for a body framed at `S`, both in the scooter's frame. */
function setLimbs(rp: RiderPose, steer: number, hands: number, feet: [Vector3, Vector3], footW: [number, number], frameS: Vector3) {
  for (let i = 0; i < 2; i++) {
    grip(i, steer, rp.hands[i]).sub(frameS);
    rp.handWeight[i] = hands;
    rp.feet[i].copy(feet[i]).sub(frameS);
    rp.footWeight[i] = footW[i];
    rp.footYaw[i] = FOOT_YAW[i];
  }
}

/** A foot's path from `a` to `b`, lifted in an arc: `k` 0..1. */
function stepFoot(a: Vector3, b: Vector3, k: number, lift: number, out: Vector3) {
  return out.copy(a).lerp(b, k).setY(lerp(a.y, b.y, k) + Math.sin(Math.PI * k) * lift);
}

const feetNow: [Vector3, Vector3] = [new Vector3(), new Vector3()];

function mountPose(rp: RiderPose, t: number, side: number) {
  // The body: from standing beside, over onto the deck.
  const u = smooth(0.3, 0.9, t / MOUNT_TIME);
  const yb = SCOOTER.deck * smooth(0.45, 0.85, t / MOUNT_TIME);
  S.set(lerp(side * SIDE_X, 0, u), yb, lerp(RIDER_Z + 0.05, RIDER_Z, u));
  // Feet on the ground beside, where the standing clip has them.
  footFrom[0].set(side * SIDE_X + 0.1, 0, RIDER_Z + 0.05);
  footFrom[1].set(side * SIDE_X - 0.1, 0, RIDER_Z + 0.05);
  // The foot nearer the deck goes first.
  const first = side > 0 ? 1 : 0;
  const k1 = smooth(0.3, 0.6, t / MOUNT_TIME);
  const k2 = smooth(0.62, 0.95, t / MOUNT_TIME);
  stepFoot(footFrom[first], DECK_FEET[first], k1, 0.2, feetNow[first]);
  stepFoot(footFrom[1 - first], DECK_FEET[1 - first], k2, 0.2, feetNow[1 - first]);
  const w = smooth(0, 0.15, t / MOUNT_TIME);
  setLimbs(rp, 0, smooth(0, 0.3, t / MOUNT_TIME), feetNow, [w, w], S);
  const k = smooth(0.6, 1, t / MOUNT_TIME);
  rp.hipDrop = 0.04 * k + 0.05 * Math.sin(Math.PI * smooth(0.25, 0.95, t / MOUNT_TIME));
  rp.hipForward = 0;
  rp.bow = 0.1 * k + 0.08 * smooth(0, 0.3, t / MOUNT_TIME);
  rp.lean = side * 0.08 * Math.sin(Math.PI * u);
  rp.twist = 0;
  rp.look = 0;
}

function dismountPose(rp: RiderPose, t: number, side: number) {
  const u = smooth(0.15, 0.7, t / DISMOUNT_TIME);
  const yb = SCOOTER.deck * (1 - smooth(0.1, 0.5, t / DISMOUNT_TIME));
  S.set(lerp(0, side * SIDE_X, u), yb, lerp(RIDER_Z, RIDER_Z + 0.05, u));
  footTo[0].set(side * SIDE_X + 0.1, 0, RIDER_Z + 0.05);
  footTo[1].set(side * SIDE_X - 0.1, 0, RIDER_Z + 0.05);
  // The foot on the side we step off to goes down first.
  const first = side > 0 ? 0 : 1;
  const k1 = smooth(0.05, 0.35, t / DISMOUNT_TIME);
  const k2 = smooth(0.45, 0.78, t / DISMOUNT_TIME);
  stepFoot(DECK_FEET[first], footTo[first], k1, 0.12, feetNow[first]);
  stepFoot(DECK_FEET[1 - first], footTo[1 - first], k2, 0.18, feetNow[1 - first]);
  const w = 1 - smooth(0.8, 1, t / DISMOUNT_TIME);
  setLimbs(rp, 0, 1 - smooth(0.55, 0.8, t / DISMOUNT_TIME), feetNow, [w, w], S);
  const k = 1 - smooth(0, 0.5, t / DISMOUNT_TIME);
  rp.hipDrop = 0.04 * k + 0.05 * Math.sin(Math.PI * smooth(0, 0.7, t / DISMOUNT_TIME));
  rp.hipForward = 0;
  rp.bow = 0.1 * k;
  rp.lean = side * 0.08 * Math.sin(Math.PI * u);
  rp.twist = 0;
  rp.look = 0;
}

/** Riding: the stance, leaning, braced, knees soaking up the bumps, a foot down when stopped. */
function ridePose(r: RideState, dt: number, input: RideInput, visualLean: number) {
  S.set(0, SCOOTER.deck, RIDER_Z);
  feetNow[0].copy(DECK_FEET[0]);
  feetNow[1].copy(DECK_FEET[1]);
  // Stopped: the right foot comes down to the ground beside the deck (the scooter tilts onto it).
  if (st.footDown > 1e-3) {
    const ground = tmp.set(-0.3, 0, RIDER_Z - 0.06);
    ground.y = -ground.x * Math.tan(visualLean) + 0.01;
    stepFoot(DECK_FEET[1], ground, st.footDown, 0.06, feetNow[1]);
  }
  // Backing up: the right foot paddles the ground.
  if (r.speed < -0.1) {
    st.paddle += dt * 5;
    const c = Math.sin(st.paddle);
    feetNow[1].set(-0.28, Math.max(0, -Math.cos(st.paddle)) * 0.08, RIDER_Z - 0.1 + c * 0.2);
  }
  const bar = shownBar(r.steer);
  setLimbs(rider, bar, 1, feetNow, [1, 1], S);
  const accel = MathUtils.clamp(r.accel, -8, 6);
  const brace = r.brakeHold;
  rider.hipDrop = 0.04 + st.knees + (r.grounded ? 0 : 0.06) + brace * 0.03;
  // Pulling away the rider leans into it a little; braking, sits back against it.
  rider.hipForward = Math.max(accel, 0) * 0.003 - brace * 0.06;
  rider.bow = 0.08 + Math.max(accel, 0) * 0.01 - brace * 0.14;
  rider.lean = visualLean * 0.15 + (st.footDown > 0 ? -0.04 * st.footDown : 0);
  // Shoulders turn with the bar, so the inside arm reaches its grip.
  rider.twist = bar * 0.6;
  rider.look = bar * 0.5 + MathUtils.clamp(r.yawRate * 0.12, -0.3, 0.3);
  void input;
}

// --- The frame -------------------------------------------------------------------------------
const out: RideFrame = { owns: false, holdInput: false, clip: null, shake: 0, speed: 0, riding: false, thrown: 0, crouch: 0 };
const spot = new Vector3();
const other = new Vector3();

/** The nearest scooter the player can take: theirs, or a dock bay. */
function nearest(s: PlayerState): { pose: ScooterPose; bay: number } | null {
  if (mine.active && Math.hypot(mine.pose.x - s.x, mine.pose.z - s.z) < RIDE_REACH) return { pose: mine.pose, bay: -1 };
  let best: { pose: ScooterPose; bay: number } | null = null;
  let bestD = RIDE_REACH;
  dockBays().forEach((b, i) => {
    const d = Math.hypot(b.x - s.x, b.z - s.z);
    if (d < bestD) {
      bestD = d;
      best = { pose: b, bay: i };
    }
  });
  return best;
}

function parkMine() {
  const p = mine.pose;
  p.ridden = false;
  p.stand = 1;
  p.brake = 0;
  p.susp = 0;
  p.lean = 0;
  settle(p);
}

function endRide(ctx: Ctx) {
  st.ride = null;
  st.stopping = false;
  st.footDown = 0;
  st.stillFor = 0;
  ctx.m.rider = null;
  ctx.view(false);
  st.phase = "walk";
}

export const rideControl = {
  frame(dt: number, ctx: Ctx): RideFrame {
    const { s, m, g } = ctx;
    out.owns = false;
    out.holdInput = false;
    out.clip = null;
    out.thrown = 0;
    out.speed = 0;
    out.crouch = 0;
    out.shake = 0;
    st.shake = Math.max(0, st.shake - dt * 3);
    const pressed = st.pendingF;
    st.pendingF = false;
    const p = mine.pose;

    // A fallen scooter skids to a stop and settles on its side.
    if (st.falling) {
      p.fall = Math.min(1, p.fall + dt / 0.45);
      if (st.skid > 0) {
        // Back, away from whatever it hit.
        const nx = p.x - Math.sin(p.yaw) * st.skid * dt;
        const nz = p.z - Math.cos(p.yaw) * st.skid * dt;
        if (standable(nx, nz)) {
          p.x = nx;
          p.z = nz;
        } else st.skid = 0;
        st.skid = Math.max(0, st.skid - 5 * dt);
        p.wheelF -= (st.skid * dt) / SCOOTER.frontRadius;
        p.wheelR -= (st.skid * dt) / SCOOTER.rearRadius;
      }
      settle(p);
      if (p.fall >= 1 && st.skid <= 0) st.falling = false;
    }

    // Something else took the player (a teleport, a scripted walk, a seat): off at once.
    if (ctx.taken && st.phase !== "walk") {
      if (st.phase !== "approach" && st.phase !== "pickup") parkMine();
      if (st.phase === "pickup") p.fall = 0;
      endRide(ctx);
      settle(p);
    }

    switch (st.phase) {
      case "walk": {
        const can = ctx.exploring && s.grounded && !interiorSession.active;
        const near = can ? nearest(s) : null;
        setHint(near ? (near.pose === p && p.fall > 0.5 ? "pickup" : "ride") : null);
        if (near && pressed && !st.falling) {
          if (near.bay >= 0) {
            // A fresh scooter out of the dock; the old one (if any) goes home.
            mine.active = true;
            mine.pose = scooterPose(near.pose.x, near.pose.z, near.pose.yaw);
          }
          const sp = mine.pose;
          const lx = Math.cos(sp.yaw);
          const lz = -Math.sin(sp.yaw);
          st.side = (s.x - sp.x) * lx + (s.z - sp.z) * lz >= 0 ? 1 : -1;
          sideSpot(sp, st.side, spot);
          if (!standable(spot.x, spot.z)) {
            sideSpot(sp, -st.side, other);
            if (standable(other.x, other.z)) {
              st.side = -st.side;
              spot.copy(other);
            }
          }
          const dist = Math.hypot(spot.x - s.x, spot.z - s.z);
          st.next = sp.fall > 0.5 ? "pickup" : "mount";
          st.approachFor = dist > 0.06 ? Math.max(0.3, dist / 1.7) : 0;
          if (st.approachFor > 0) ctx.glide(spot.x, spot.z, sp.yaw, st.approachFor);
          st.phase = "approach";
          st.t = 0;
          setHint(null);
        }
        break;
      }
      case "approach": {
        out.holdInput = true;
        st.t += dt;
        if (st.t >= st.approachFor + 0.02) {
          st.t = 0;
          st.phase = st.next;
          if (st.phase === "mount") ctx.view(true);
        }
        break;
      }
      case "mount": {
        st.t = Math.min(st.t + dt, MOUNT_TIME);
        p.steer = lerp(p.steer, 0, Math.min(1, dt * 8));
        p.stand = 1 - smooth(0.18, 0.45, st.t / MOUNT_TIME);
        p.ridden = st.t > MOUNT_TIME * 0.6;
        mountPose(rider, st.t, st.side);
        m.rider = rider;
        placeBody(g, s, p, 0, S);
        out.owns = true;
        out.clip = "idle";
        if (st.t >= MOUNT_TIME) {
          st.ride = createRide(p.x, p.z, p.yaw, islandRideWorld);
          st.phase = "ride";
          st.t = 0;
          st.stillFor = 0;
          st.footDown = 0;
          setHint("off");
        }
        break;
      }
      case "ride": {
        const r = st.ride!;
        if (pressed) st.stopping = true;
        const ri: RideInput = {
          throttle: ctx.exploring && ctx.input.forward > 0 && !st.stopping,
          brake: !ctx.exploring || st.stopping || ctx.input.forward < 0,
          steer: ctx.exploring ? -ctx.input.right : 0,
          sport: ctx.exploring && ctx.input.run,
          hop: ctx.exploring && ctx.jump && !st.stopping,
        };
        // Getting off: hold the brakes until slow, never back up.
        if (st.stopping && r.speed <= 0.05) ri.brake = false;
        const ev = stepRide(r, ri, dt, islandRideWorld);
        if (ev.jolt > 0) {
          st.kneesVel += ev.jolt * 1.6;
          st.shake = Math.max(st.shake, ev.jolt);
        }
        // Knees: a spring soaking up knocks.
        st.kneesVel += (-180 * st.knees - 16 * st.kneesVel) * dt;
        st.knees = MathUtils.clamp(st.knees + st.kneesVel * dt, -0.02, 0.14);
        // Stopped with no throttle: a foot comes down and the scooter rests on it.
        const still = Math.abs(r.speed) < 0.25 && !ri.throttle && r.grounded;
        st.stillFor = still ? st.stillFor + dt : 0;
        st.footDown = MathUtils.clamp(st.footDown + (st.stillFor > 0.25 && !st.stopping ? 1 : -1) * dt * 4, 0, 1);
        const footLean = -0.1;
        const visualLean = lerp(r.lean, footLean, smooth(0, 1, st.footDown));

        p.x = r.x;
        p.y = r.y;
        p.z = r.z;
        p.yaw = r.yaw;
        p.pitch = r.pitch;
        p.lean = visualLean;
        p.susp = r.susp;
        p.steer = shownBar(r.steer);
        p.wheelF = r.wheelF;
        p.wheelR = r.wheelR;
        p.brake = r.brakeHold;
        p.stand = 0;
        p.ridden = true;
        p.fall = 0;

        if (ev.crashed) {
          // Thrown: the scooter bounces back off what it hit and falls over; the rider comes off
          // beside it (whichever side has room, else behind it) and stumbles on a step or two.
          const heading = r.yaw;
          let px = r.x;
          let pz = r.z;
          for (const [sx, sz] of [[SIDE_X * 1.3, 0.2], [-SIDE_X * 1.3, 0.2], [0, -1]] as const) {
            worldOf(p, tmp.set(sx, 0, sz), spot);
            if (standable(spot.x, spot.z)) {
              px = spot.x;
              pz = spot.z;
              break;
            }
          }
          p.fallSide = r.lean >= 0 ? 1 : -1;
          p.fall = 0;
          p.stand = 0;
          p.ridden = false;
          p.brake = 0;
          st.falling = true;
          st.skid = 1.4;
          endRide(ctx);
          s.x = px;
          s.z = pz;
          s.y = surfaceHeight(px, pz);
          s.yaw = heading;
          s.grounded = true;
          s.vy = 0;
          if (g) g.quaternion.identity();
          out.thrown = 2.6;
          st.shake = 1;
          out.shake = 1;
          setHint(null);
          mineSync.draw?.();
          return out;
        }

        ridePose(r, dt, ri, visualLean);
        m.rider = rider;
        placeBody(g, s, p, visualLean, S);
        out.owns = true;
        out.clip = "idle";
        out.speed = Math.abs(r.speed);
        if (st.stopping && Math.abs(r.speed) <= DISMOUNT_SPEED * 0.3) {
          // Off to the left, else the right, else wherever: whichever side has room.
          st.side = standable(...xz(sideSpot(p, 1, spot))) ? 1 : standable(...xz(sideSpot(p, -1, spot))) ? -1 : 1;
          st.phase = "dismount";
          st.t = 0;
          setHint(null);
        }
        break;
      }
      case "dismount": {
        st.t = Math.min(st.t + dt, DISMOUNT_TIME);
        const r = st.ride;
        if (r) p.lean = lerp(p.lean, 0, Math.min(1, dt * 6));
        p.stand = smooth(0.6, 0.85, st.t / DISMOUNT_TIME);
        p.brake = 0;
        p.ridden = st.t < DISMOUNT_TIME * 0.7;
        dismountPose(rider, st.t, st.side);
        m.rider = rider;
        placeBody(g, s, p, p.lean, S);
        out.owns = true;
        out.clip = "idle";
        if (st.t >= DISMOUNT_TIME) {
          parkMine();
          endRide(ctx);
          sideSpot(p, st.side, spot);
          s.x = spot.x;
          s.z = spot.z;
          s.y = surfaceHeight(spot.x, spot.z);
          s.yaw = p.yaw;
          s.speed = 0;
          s.moved = 0;
          s.vy = 0;
          s.grounded = true;
          if (g) g.quaternion.identity();
          out.owns = false;
          out.clip = null;
        }
        break;
      }
      case "pickup": {
        out.holdInput = true;
        st.t = Math.min(st.t + dt, PICKUP_TIME);
        const k = st.t / PICKUP_TIME;
        out.crouch = Math.sin(Math.PI * k) * 0.8;
        p.fall = 1 - smooth(0.25, 1, k);
        settle(p);
        if (st.t >= PICKUP_TIME) {
          p.fall = 0;
          p.stand = 1;
          st.phase = "walk";
        }
        break;
      }
    }
    out.riding = isRiding();
    out.shake = Math.max(out.shake, st.shake);
    // The model drawn from this frame's pose, where the body was just put on it.
    mineSync.draw?.();
    return out;
  },
};

const xz = (v: Vector3): [number, number] => [v.x, v.z];

/** Dev only: the controller's state, for the console (`__explore.ride()`). */
export const rideDebug = () => ({ phase: st.phase, t: st.t, side: st.side, ride: st.ride, mine, rider });

/** True while the player's own scooter is out of the dock (the map shows it). */
export const scooterAway = () => mine.active && bayOfMine() < 0;

/** The follow camera's riding settings (distance and pitch), for the Explorer. */
export const RIDE_VIEW = { dist: RIDE_CAMERA.dist, pitch: RIDE_CAMERA.pitch, ahead: 0 };

// --- Sharing (multiplayer) -------------------------------------------------------------------
/** The player's scooter and their place on it, for the state sent to others. */
export function rideShare(): { sc?: number[]; rd?: number[] } {
  if (!mine.active) return {};
  const p = mine.pose;
  const sc = [p.x, p.y + p.susp, p.z, p.yaw, p.pitch, p.lean, p.steer, p.stand, p.fall * p.fallSide, p.brake];
  const kind = st.phase === "mount" ? 1 : st.phase === "ride" ? 2 : st.phase === "dismount" ? 3 : 0;
  if (!kind) return { sc };
  const progress = kind === 1 ? st.t / MOUNT_TIME : kind === 3 ? st.t / DISMOUNT_TIME : 0;
  return { sc, rd: [kind, progress, st.side] };
}

/** A pose for another person's scooter from what they sent. */
export function remoteScooter(sc: number[], out: ScooterPose, moved: number): ScooterPose {
  const [x, y, z, yaw, pitch, lean, steer, stand, fall, brake] = sc;
  out.x = x;
  out.y = y;
  out.z = z;
  out.yaw = yaw;
  out.pitch = pitch;
  out.lean = lean;
  out.steer = steer;
  out.stand = stand;
  out.fall = Math.abs(fall);
  out.fallSide = fall < 0 ? -1 : 1;
  out.brake = brake;
  out.susp = 0;
  // The wheels turn with the ground covered (sent positions carry no spin).
  out.wheelF += moved / SCOOTER.frontRadius;
  out.wheelR += moved / SCOOTER.rearRadius;
  return out;
}

/**
 * Another person on their scooter: frames their body on it (the group) and writes their rider
 * pose, from what they sent. False when they're not on it.
 */
export function remoteRider(p: ScooterPose, rd: number[] | undefined, g: Group, rp: RiderPose): boolean {
  if (!rd) return false;
  const [kind, progress, side] = rd;
  if (kind === 1) mountPose(rp, progress * MOUNT_TIME, side);
  else if (kind === 3) dismountPose(rp, progress * DISMOUNT_TIME, side);
  else {
    S.set(0, SCOOTER.deck, RIDER_Z);
    setLimbs(rp, p.steer, 1, DECK_FEET, [1, 1], S);
    rp.hipDrop = 0.04 + p.brake * 0.03;
    rp.hipForward = -p.brake * 0.07;
    rp.bow = 0.1 - p.brake * 0.16;
    rp.lean = p.lean * 0.15;
    rp.twist = p.steer * 0.45;
    rp.look = p.steer * 0.5;
  }
  scooterQuat(p, p.lean, q);
  offset.copy(S).applyQuaternion(q);
  g.position.set(p.x + offset.x, p.y + offset.y, p.z + offset.z);
  g.quaternion.copy(q);
  return true;
}
