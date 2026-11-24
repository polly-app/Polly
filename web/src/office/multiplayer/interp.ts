// Smoothing other people's motion (pure, tested).
//
// States arrive in batches, stamped with the server's time. Each peer keeps a short track of them
// and is drawn `INTERP_DELAY_MS` in the past, between the two states around that moment: position
// linear, yaw the short way round, the body clip and space from the earlier state. Past the newest
// state the peer holds still (no guessing ahead). A jump in space or over `SNAP_DISTANCE` (a
// teleport, a lift) clears the track so the peer snaps instead of sliding across the map.
//
// The server clock is estimated from batch stamps: the largest (server - local) seen, which is
// the least-delayed message, eased down very slowly so render time never runs backwards.

import { type PeerState, sameSpace } from "../../shared/net";

export const INTERP_DELAY_MS = 120;
export const SNAP_DISTANCE = 3;
const KEEP_MS = 1000;
/** How fast the clock estimate may fall back, ms per second, when the network gets slower. */
const CLOCK_DRIFT = 2;

export type Sample = { t: number; s: PeerState };
export type Track = { samples: Sample[] };

export const createTrack = (): Track => ({ samples: [] });

const far = (a: PeerState, b: PeerState) => !sameSpace(a.sp, b.sp) || Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) > SNAP_DISTANCE;

/** Adds a state stamped `t` (server ms). Out-of-order or older states are ignored. */
export function push(track: Track, t: number, s: PeerState): void {
  const last = track.samples[track.samples.length - 1];
  if (last && (s.seq <= last.s.seq || t < last.t)) return;
  if (last && far(last.s, s)) track.samples.length = 0;
  track.samples.push({ t, s });
}

export type View = { x: number; y: number; z: number; yaw: number; anim: PeerState["anim"]; spd: number; air: number; sp: PeerState["sp"]; sc?: number[]; rd?: number[] };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
function lerpAngle(a: number, b: number, k: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * k;
}

const view = (s: PeerState): View => ({ x: s.p[0], y: s.p[1], z: s.p[2], yaw: s.yaw, anim: s.anim, spd: s.spd, air: s.air, sp: s.sp, sc: s.sc, rd: s.rd });

/** The scooter between two states: every part linear, its heading the short way round. */
function lerpScooter(a: number[] | undefined, b: number[] | undefined, k: number): number[] | undefined {
  if (!a || !b) return a;
  return a.map((v, i) => (i === 3 ? lerpAngle(v, b[i], k) : lerp(v, b[i], k)));
}

/** Getting on or off runs on: the progress moves between two states of the same move. */
function lerpRider(a: number[] | undefined, b: number[] | undefined, k: number): number[] | undefined {
  if (!a || !b || a[0] !== b[0]) return a;
  return [a[0], lerp(a[1], b[1], k), a[2]];
}

/** Where to draw the peer at `renderTime` (server ms). Null with no states yet. Trims old states. */
export function sample(track: Track, renderTime: number): View | null {
  const ss = track.samples;
  if (ss.length === 0) return null;
  // Keep one state at or before the render time; drop older ones once they are a second behind.
  while (ss.length > 2 && ss[1].t <= renderTime && ss[0].t < renderTime - KEEP_MS) ss.shift();
  if (renderTime <= ss[0].t) return view(ss[0].s);
  for (let i = 0; i < ss.length - 1; i++) {
    const a = ss[i];
    const b = ss[i + 1];
    if (renderTime < b.t) {
      const k = (renderTime - a.t) / (b.t - a.t);
      return {
        x: lerp(a.s.p[0], b.s.p[0], k),
        y: lerp(a.s.p[1], b.s.p[1], k),
        z: lerp(a.s.p[2], b.s.p[2], k),
        yaw: lerpAngle(a.s.yaw, b.s.yaw, k),
        anim: a.s.anim,
        spd: lerp(a.s.spd, b.s.spd, k),
        air: lerp(a.s.air, b.s.air, k),
        sp: a.s.sp,
        sc: lerpScooter(a.s.sc, b.s.sc, k),
        rd: lerpRider(a.s.rd, b.s.rd, k),
      };
    }
  }
  return view(ss[ss.length - 1].s);
}

export type Clock = { offset: number | null; at: number };
export const createClock = (): Clock => ({ offset: null, at: 0 });

/** Learns from a message stamped `serverTime` that arrived at local time `now`. */
export function observe(clock: Clock, serverTime: number, now: number): void {
  const seen = serverTime - now;
  if (clock.offset === null) {
    clock.offset = seen;
  } else {
    const eased = clock.offset - (CLOCK_DRIFT * Math.max(0, now - clock.at)) / 1000;
    clock.offset = Math.max(eased, seen);
  }
  clock.at = now;
}

/** The server's time now, as best known. */
export const serverNow = (clock: Clock, now: number): number => now + (clock.offset ?? 0);
