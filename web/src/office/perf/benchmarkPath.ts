// The benchmark path: a fixed list of segments and the player and camera poses along it, as pure
// functions of the seed and the path time. No React, no three.js.

import type { SegmentKind } from "./report";

export type Pose = { x: number; y: number; z: number; yaw: number };
export type Segment = { id: string; kind: SegmentKind; start: number; end: number; level?: number };
export type PathAction = "walk" | "ride" | "idle";

/** World <-> HQ-local transform for the walk-in. Identity by default (tests). */
export type PathFrame = {
  localToWorld(x: number, z: number): [number, number];
  localYawToWorld(yaw: number): number;
  /** Ground height at a world point (y of the poses). */
  ground(x: number, z: number): number;
};

export const IDENTITY_FRAME: PathFrame = {
  localToWorld: (x, z) => [x, z],
  localYawToWorld: (yaw) => yaw,
  ground: () => 0,
};

/** Seconds of path time per rAF tick: path time never depends on the frame rate. */
export const PATH_TICK = 1 / 120;

export const OUTDOOR = {
  duration: 12,
  /** The plaza loop: centre and radius in world metres (the plaza is at the origin). */
  cx: 0,
  cz: 0,
  radius: 9,
  /** Three quarters of a lap: a jog (~3.5 m/s). */
  laps: 0.75,
} as const;

export const WALK_IN = {
  duration: 6,
  /** HQ-local points: on the plaza in front of the doors, and inside the lobby. */
  from: [0, 22] as const,
  to: [0, 14.5] as const,
  /** The walk itself takes this long; the rest of the segment lets the lobby settle. */
  walk: 2.4,
} as const;

export const RIDE_SEGMENT = {
  /** Up at the start, back down to the lobby at `back`, settled by `duration`. */
  duration: 10,
  back: 5,
} as const;

/** Camera rig behind the player (matches the explore defaults). */
export const CAMERA = { dist: 4.4, pitch: (11 * Math.PI) / 180, lookHeight: 1.55 } as const;

/** Outdoors, then the walk-in, then one ride per active floor (the lobby excluded), in order. */
export function benchmarkSegments(activeFloors: readonly number[]): Segment[] {
  const out: Segment[] = [];
  let t = 0;
  out.push({ id: "outdoor", kind: "outdoor", start: t, end: (t += OUTDOOR.duration) });
  out.push({ id: "walk-in", kind: "walk-in", start: t, end: (t += WALK_IN.duration) });
  const floors = [...new Set(activeFloors)].filter((l) => Number.isInteger(l) && l !== 0).sort((a, b) => a - b);
  for (const level of floors) out.push({ id: `ride-${level}`, kind: "ride", level, start: t, end: (t += RIDE_SEGMENT.duration) });
  return out;
}

/** The segment playing at path time `t` (the last one once the path is over). */
export function segmentAt(t: number, segments: readonly Segment[]): Segment | null {
  if (segments.length === 0) return null;
  for (const s of segments) if (t < s.end) return s;
  return segments[segments.length - 1];
}

const smooth = (u: number) => u * u * (3 - 2 * u);
const clamp01 = (u: number) => Math.min(Math.max(u, 0), 1);

/** A start angle on the loop from the seed, so different seeds start at different points. */
const startAngle = (seed: number) => ((((Math.imul(seed | 0, 2654435761) >>> 0) % 3600) / 3600) * Math.PI * 2);

function cameraBehind(p: Pose): Pose {
  const h = Math.cos(CAMERA.pitch) * CAMERA.dist;
  return {
    x: p.x - Math.sin(p.yaw) * h,
    y: p.y + CAMERA.lookHeight + Math.sin(CAMERA.pitch) * CAMERA.dist,
    z: p.z - Math.cos(p.yaw) * h,
    yaw: p.yaw,
  };
}

/** The player and camera at path time `t`. Same inputs, same output. */
export function samplePath(
  seed: number,
  t: number,
  segments: readonly Segment[],
  frame: PathFrame = IDENTITY_FRAME,
): { player: Pose; camera: Pose; action: PathAction; segment: Segment | null } {
  const seg = segmentAt(t, segments);
  let player: Pose;
  let action: PathAction = "walk";
  if (!seg || seg.kind === "outdoor") {
    const u = seg ? clamp01((t - seg.start) / (seg.end - seg.start)) : 0;
    const a = startAngle(seed) + u * OUTDOOR.laps * Math.PI * 2;
    const x = OUTDOOR.cx + Math.cos(a) * OUTDOOR.radius;
    const z = OUTDOOR.cz + Math.sin(a) * OUTDOOR.radius;
    // Counter-clockwise tangent; forward is (sin yaw, cos yaw).
    player = { x, y: frame.ground(x, z), z, yaw: Math.atan2(-Math.sin(a), Math.cos(a)) };
  } else if (seg.kind === "walk-in") {
    const u = smooth(clamp01((t - seg.start) / WALK_IN.walk));
    const lx = WALK_IN.from[0] + (WALK_IN.to[0] - WALK_IN.from[0]) * u;
    const lz = WALK_IN.from[1] + (WALK_IN.to[1] - WALK_IN.from[1]) * u;
    const [x, z] = frame.localToWorld(lx, lz);
    player = { x, y: frame.ground(x, z), z, yaw: frame.localYawToWorld(Math.PI) };
    if (t - seg.start >= WALK_IN.walk) action = "idle";
  } else {
    // In the lift: the interior places the player; the pose here is the lobby arrival point.
    const [x, z] = frame.localToWorld(WALK_IN.to[0], WALK_IN.to[1]);
    player = { x, y: frame.ground(x, z), z, yaw: frame.localYawToWorld(Math.PI) };
    action = "ride";
  }
  return { player, camera: cameraBehind(player), action, segment: seg };
}

/** Total path length in seconds. */
export const pathDuration = (segments: readonly Segment[]): number => (segments.length ? segments[segments.length - 1].end : 0);
