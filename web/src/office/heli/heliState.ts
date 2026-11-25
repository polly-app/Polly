// The helicopter's pose: where it is and what its moving parts do. The title screen's film flies
// it (intro/heliFilm.ts) while the film has the camera; otherwise it stands parked on the helipad,
// rotors still and door shut. Helicopter.tsx draws whichever applies. Nobody can board or fly it.

import { Euler, Matrix4, Vector3 } from "three";
import { HELIPAD_AT, HELIPAD_YAW, helipadTop } from "../world/helipadSite";

export type HeliPose = {
  /** The point on the ground under the mast (the model's origin), world metres. */
  x: number;
  y: number;
  z: number;
  /** Heading about y (nose along +Z at 0), nose-up pitch and left-side-down roll, radians. */
  yaw: number;
  pitch: number;
  roll: number;
  /** Main rotor and tail fan speed: 0 stopped, 1 flight speed. */
  rotor: number;
  /** The left rear sliding door: 0 shut, 1 slid fully open. */
  door: number;
  /** Beacons and navigation lights on. */
  lights: boolean;
  /** Someone in the pilot's seat (only while the film runs). */
  pilot: boolean;
  /** Rotor wash on the ground under it, 0 to 1 (dust blown off the pad). */
  wash: number;
};

export const newPose = (): HeliPose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, rotor: 0, door: 0, lights: false, pilot: false, wash: 0 });

/** Parked on the pad: rotors still, door shut, lights off, nobody aboard. */
export function parkedPose(out: HeliPose = newPose()): HeliPose {
  out.x = HELIPAD_AT.x;
  out.y = helipadTop();
  out.z = HELIPAD_AT.z;
  out.yaw = HELIPAD_YAW;
  out.pitch = 0;
  out.roll = 0;
  out.rotor = 0;
  out.door = 0;
  out.lights = false;
  out.pilot = false;
  out.wash = 0;
  return out;
}

/**
 * The film's hold on the helicopter: `pose` is written every frame while `active`. When the film
 * lets go (Enter), the helicopter is drawn parked.
 */
export const filmHeli: { active: boolean; pose: HeliPose } = { active: false, pose: parkedPose() };

/**
 * Seats and the doorway in the helicopter's own frame (metres; x to its left, y up from the skids,
 * z forward), measured from the prepared model (scripts/helicopter/prep_helicopter.py).
 */
export const CABIN = {
  /**
   * Left rear seat: where a seated body's feet go. The sit clip carries the hips about 0.55 m over
   * the feet, so the hips land on the cushion (1.36 m; the floor is at 1.01 m, the feet hidden by the
   * skin below the window).
   */
  rearSeat: { x: 0.58, y: 0.8, z: 1.17 },
  /** Right front seat, the pilot's. */
  pilotSeat: { x: -0.58, y: 0.8, z: 2.07 },
  /** Sitting on the door's sill (0.9 m), legs out: the body's feet. */
  sill: { x: 1.2, y: 0.35, z: 1.24 },
  /** Standing on the pad just outside the door. */
  out: { x: 1.9, y: 0, z: 1.27 },
} as const;

const frame = new Matrix4();
const turn = new Euler(0, 0, 0, "YXZ");
const at = new Vector3();

/** A point in the helicopter's frame to world space, for a helicopter at `p` (pitched and rolled as it flies). */
export function cabinToWorld(p: HeliPose, x: number, y: number, z: number): { x: number; y: number; z: number } {
  frame.makeRotationFromEuler(turn.set(-p.pitch, p.yaw, -p.roll, "YXZ"));
  at.set(x, y, z).applyMatrix4(frame);
  return { x: p.x + at.x, y: p.y + at.y, z: p.z + at.z };
}
