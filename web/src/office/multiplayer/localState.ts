// When to send the player's own state: only when it changed past a small threshold, and at most
// every `SEND_INTERVAL_MS`. A player standing still sends nothing (pings keep the socket alive).

import { PEER_ANIMS, type PeerAnim, type PeerState, sameSpace, SEND_INTERVAL_MS, type Space } from "../../shared/net";

export const MOVE_EPS = 0.02;
export const YAW_EPS = 0.02;
/** A peer that last heard "walking" keeps walking; resend now and then so a lost message heals. */
export const REFRESH_MS = 2000;

export type Draft = { x: number; y: number; z: number; yaw: number; anim: PeerAnim; spd: number; air: number; sp: Space };

export const animFor = (clip: string): PeerAnim => ((PEER_ANIMS as readonly string[]).includes(clip) ? (clip as PeerAnim) : "idle");

export function changed(a: Draft, b: Draft): boolean {
  return (
    Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > MOVE_EPS ||
    Math.abs(a.yaw - b.yaw) > YAW_EPS ||
    a.anim !== b.anim ||
    Math.abs(a.air - b.air) > 0.1 ||
    (a.spd < 0.05) !== (b.spd < 0.05) ||
    !sameSpace(a.sp, b.sp)
  );
}

/** True when `next` should go out at `now`, given what was last sent and when. */
export function shouldSend(last: { draft: Draft; at: number } | null, next: Draft, now: number): boolean {
  if (!last) return true;
  if (now - last.at < SEND_INTERVAL_MS) return false;
  return changed(last.draft, next) || (now - last.at >= REFRESH_MS && (last.draft.anim !== "idle" || last.draft.spd > 0.05));
}

export const toState = (d: Draft, seq: number): PeerState => ({ p: [d.x, d.y, d.z], yaw: d.yaw, anim: d.anim, spd: d.spd, air: d.air, sp: d.sp, seq });
