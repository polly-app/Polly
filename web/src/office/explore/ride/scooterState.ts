// Where scooters are: the dock on the HQ's entrance plaza (four bays, always full), and the
// player's own scooter once taken, wherever it was left. Plain mutable state, read every frame
// by the scooter models (Scooters.tsx) and written by the ride controller.

import { LOTS, lotPoint } from "../../world/city";
import { surfaceHeight } from "../walkable";
import { axles } from "./ridePhysics";
import { SCOOTER } from "./rideConstants";

/** Everything a scooter model needs to draw itself. */
export type ScooterPose = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Nose-up pitch and left lean of the whole scooter, radians. */
  pitch: number;
  lean: number;
  /** Lying on its side: 0 upright, 1 down; and which side (+1 its left, -1 its right). */
  fall: number;
  fallSide: number;
  /** The deck's rise on its suspension, metres. */
  susp: number;
  /** The bar's angle (positive left), and the wheels' spin. */
  steer: number;
  wheelF: number;
  wheelR: number;
  /** 0 folded up (riding), 1 down (parked). */
  stand: number;
  /** 0..1 how hard the brakes are on (the rear light). */
  brake: number;
  /** Someone is on it (its lamp is on). */
  ridden: boolean;
};

export function scooterPose(x: number, z: number, yaw: number): ScooterPose {
  const p: ScooterPose = { x, y: 0, z, yaw, pitch: 0, lean: 0, fall: 0, fallSide: 1, susp: 0, steer: 0, wheelF: 0, wheelR: 0, stand: 1, brake: 0, ridden: false };
  settle(p);
  return p;
}

/** Stands a parked scooter on the ground where it is: height and pitch from under its wheels. */
export function settle(p: ScooterPose): void {
  const [fx, fz, rx, rz] = axles(p.x, p.z, p.yaw);
  const gf = surfaceHeight(fx, fz);
  const gr = surfaceHeight(rx, rz);
  p.y = (gf + gr) / 2;
  p.pitch = Math.atan2(gf - gr, SCOOTER.wheelbase);
}

/**
 * The dock's bays: on the forecourt in front of the doors, just right of the way out (HQ frame
 * x -2.5 to -5.05, z 29.3, near the forecourt's front edge), a few steps ahead of where the player
 * starts, so the follow camera has all four in view from the first frame. Facing out from the
 * doors, clear of the posts along the edge.
 */
export const DOCK_BAYS = 4;
/** Bay to bay, metres. */
export const BAY_SPACING = 0.85;
const BAY_X0 = -2.5;
const BAY_Z = 29.3;

let bays: ScooterPose[] | null = null;
export function dockBays(): ScooterPose[] {
  if (bays) return bays;
  const hq = LOTS[0];
  const [ox, oz] = lotPoint(hq, 0, 0);
  const [ux, uz] = lotPoint(hq, 0, 1);
  const out = Math.atan2(ux - ox, uz - oz);
  bays = Array.from({ length: DOCK_BAYS }, (_, i) => {
    const [x, z] = lotPoint(hq, BAY_X0 - i * BAY_SPACING, BAY_Z);
    return scooterPose(x, z, out);
  });
  return bays;
}

/** The dock's own frame (centre of the bays, facing out), for the rack. */
export function dockFrame(): { x: number; y: number; z: number; yaw: number } {
  const b = dockBays();
  const first = b[0];
  const last = b[b.length - 1];
  return { x: (first.x + last.x) / 2, y: Math.min(...b.map((p) => p.y)), z: (first.z + last.z) / 2, yaw: first.yaw };
}

/** The player's own scooter, once taken from the dock. */
export const mine: { active: boolean; pose: ScooterPose } = { active: false, pose: scooterPose(0, 0, 0) };

/**
 * Draws a scooter's model from its pose at once. Whoever moves a rider calls it right after
 * placing the body: the model's own frame callback may run before theirs, and then it would be
 * drawn where the scooter was a frame ago, the body that far ahead of it, the stem through the
 * rider at speed (0.18 m at 11 m/s and 60 fps) and the gap changing with every frame's length.
 */
export type ScooterSync = { draw: (() => void) | null };
/** The player's own scooter's (Scooters.tsx sets it, the ride controller calls it). */
export const mineSync: ScooterSync = { draw: null };

/** The bay `mine` stands in, or -1. A bay with the player's scooter in it doesn't draw its own. */
export function bayOfMine(): number {
  if (!mine.active) return -1;
  const b = dockBays();
  for (let i = 0; i < b.length; i++) if (Math.hypot(b[i].x - mine.pose.x, b[i].z - mine.pose.z) < 0.45) return i;
  return -1;
}
