// The mouse (or trackpad) as the paddle: the cursor's place in the window maps to the paddle box,
// its speed (smoothed over 3 samples) gives the swing (paddleMap.ts). Inputs go out at most 30 Hz
// and only when the paddle moved, so a still paddle sends nothing.

import { tt } from "../../shared/net/games";

export const SEND_MS = 1000 / 30;
/** A paddle that moved less than this (m), with no speed, is still. */
const STILL_M = 0.004;

let u = 0.5;
let w = 0.5;
let attached = 0;
const tracker = new tt.VelocityTracker(3);

const onMove = (e: PointerEvent) => {
  u = e.clientX / Math.max(1, window.innerWidth);
  w = 1 - e.clientY / Math.max(1, window.innerHeight);
};

/** Starts following the pointer; returns the function that stops. */
export function attachMouse(): () => void {
  if (attached++ === 0) window.addEventListener("pointermove", onMove, { passive: true });
  tracker.reset();
  return () => {
    if (--attached === 0) window.removeEventListener("pointermove", onMove);
  };
}

/** The paddle pose for `seat` at time `now` (ms). */
export function mousePose(seat: tt.Seat, now: number): tt.PaddlePose {
  const at = tt.mouseToPose(seat, u, w);
  const vel = tracker.push(at.p, now / 1000);
  return tt.mouseToPose(seat, u, w, vel);
}

/** Decides whether a pose goes out now: at most every SEND_MS, and only when it changed. */
export function shouldSendPose(last: { pose: tt.PaddlePose; at: number } | null, pose: tt.PaddlePose, now: number): boolean {
  if (!last) return true;
  if (now - last.at < SEND_MS) return false;
  const moved = Math.hypot(pose.p[0] - last.pose.p[0], pose.p[1] - last.pose.p[1], pose.p[2] - last.pose.p[2]);
  const speed = Math.hypot(...pose.v);
  const lastSpeed = Math.hypot(...last.pose.v);
  return moved > STILL_M || Math.abs(speed - lastSpeed) > 0.05;
}
