// When to send the player's own state: only when it changed past a small threshold, and at most
// every `SEND_INTERVAL_MS`. A player standing still sends nothing (pings keep the socket alive).

import { PEER_ANIMS, type PeerAnim, type PeerState, sameSpace, SEND_INTERVAL_MS, type Space } from "../../shared/net";

export const MOVE_EPS = 0.02;
export const YAW_EPS = 0.02;
/** A peer that last heard "walking" keeps walking; resend now and then so a lost message heals. */
export const REFRESH_MS = 2000;

export type Draft = { x: number; y: number; z: number; yaw: number; anim: PeerAnim; spd: number; air: number; sp: Space; sc?: number[]; rd?: number[] };

/** The scooter moved or changed enough to tell others (its position, angles, stand, fall). */
function scooterChanged(a?: number[], b?: number[]): boolean {
  if (!a || !b) return a !== b;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > (i < 3 ? MOVE_EPS : 0.02)) return true;
  return false;
}

function riderChanged(a?: number[], b?: number[]): boolean {
  if (!a || !b) return a !== b;
  return a[0] !== b[0] || a[2] !== b[2] || Math.abs(a[1] - b[1]) > 0.04;
}

export const animFor = (clip: string): PeerAnim => ((PEER_ANIMS as readonly string[]).includes(clip) ? (clip as PeerAnim) : "idle");

export function changed(a: Draft, b: Draft): boolean {
  return (
    Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > MOVE_EPS ||
    Math.abs(a.yaw - b.yaw) > YAW_EPS ||
    a.anim !== b.anim ||
    Math.abs(a.air - b.air) > 0.1 ||
    (a.spd < 0.05) !== (b.spd < 0.05) ||
    !sameSpace(a.sp, b.sp) ||
    scooterChanged(a.sc, b.sc) ||
    riderChanged(a.rd, b.rd)
  );
}

/** True when `next` should go out at `now`, given what was last sent and when. */
export function shouldSend(last: { draft: Draft; at: number } | null, next: Draft, now: number): boolean {
  if (!last) return true;
  if (now - last.at < SEND_INTERVAL_MS) return false;
  return changed(last.draft, next) || (now - last.at >= REFRESH_MS && (last.draft.anim !== "idle" || last.draft.spd > 0.05));
}

export const toState = (d: Draft, seq: number): PeerState => ({
  p: [d.x, d.y, d.z],
  yaw: d.yaw,
  anim: d.anim,
  spd: d.spd,
  air: d.air,
  sp: d.sp,
  ...(d.sc ? { sc: d.sc } : {}),
  ...(d.rd ? { rd: d.rd } : {}),
  seq,
});
