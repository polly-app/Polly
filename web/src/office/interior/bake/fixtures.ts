// The designed light fixtures of a floor's ceiling, fixed per bake type (see bakeTypes.ts): slim
// linear lights over the work areas, black ceiling channels with round downlights over the ring
// corridor, wall-washers raking the Core's slatted oak flanks, and a warm light slot along the
// inner edge of the soffit by the glass. Each comes twice: as emissive geometry the app draws
// (one merged mesh, plus one for the black housings), and as an emitter the bake lights the room
// with. No live light anywhere: what they cast is in the lightmap.
//
// Pure (three only), so the bake script builds the same fixtures in Node. Everything rests on the
// floor of the level (y = 0) in HQ-local x, z; `height` is the clear height.

import { BoxGeometry, BufferGeometry, CylinderGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LANE } from "../../../shared/net/games/bowling/lane";
import { BOWLING, FURNITURE_SIZE, yawOfPlacement } from "../furniture";
import { growRect, insideOctagon, rectContains } from "../geom";
import { liftFrameFor } from "../liftFrame";
import { wallLineCorners } from "../panelPosts";
import { coveAllRound, FIXTURE, noLinearLights, raftRects, SOFFIT, shrinkOctagon } from "../shellFinish";
import { AMENITY_LEVEL, MEETING_LEVEL, type Plate } from "../specialFloors";
import type { FloorLayout, Rect } from "../types";

/** What a light is, for its colour and power (see `BAKE_LIGHTS` in bakeScene.ts). */
export type LightRole = "panel" | "uplight" | "downlight" | "washer" | "cove" | "raft" | "pendant" | "spot" | "lamp";

/** A rectangle of light facing down (or up), `sx` by `sz` metres before it is turned by `yaw` about y. */
export type AreaEmitter = { kind: "area"; role: LightRole; at: [number, number, number]; sx: number; sz: number; yaw: number; up?: boolean };
/** A small round source shining along `dir` in a cone of `angle` radians (full width). */
export type SpotEmitter = { kind: "spot"; role: LightRole; at: [number, number, number]; dir: [number, number, number]; angle: number; blend: number; radius: number };
export type Emitter = AreaEmitter | SpotEmitter;

export type Fixtures = { glow: BufferGeometry | null; housing: BufferGeometry | null; emitters: Emitter[] };

/** The black ceiling channels: width, and the downlights in them. */
export const CHANNEL = { width: 0.14, depth: 0.012, pitch: 1.2, lamp: 0.045 } as const;
/** Suspended linear lights: how far below the ceiling they hang, and their body. */
export const PENDANT_LINE = { drop: 0.42, body: 0.045, cable: 0.004 } as const;
/** Wall-washers: distance from the wall they wash, tilt toward it. */
const WASHER = { offset: 0.28, tilt: 0.42 } as const;
/** The light slot under the soffit's inner edge. */
const COVE = { width: 0.035, inset: 0.07 } as const;

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): BufferGeometry =>
  new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

const merge = (parts: BufferGeometry[]): BufferGeometry | null => {
  if (parts.length === 0) return null;
  const soup = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = mergeGeometries(soup);
  for (const g of parts) g.dispose();
  for (const g of soup) g.dispose();
  return out;
};

/**
 * The recessed linear lights of a floor where nothing may hang (`noLinearLights`): [x, z, along z].
 * The Meeting floor's hall: a column either side of the slat ceiling, between it and the downlight
 * channels, and rows across the back by S1 and the front by the glass.
 */
export function recessedLights(layout: FloorLayout): [number, number, boolean][] {
  if (layout.level !== MEETING_LEVEL) return [];
  const out: [number, number, boolean][] = [];
  for (const x of [-4.6, 4.6]) for (const z of [3.0, 5.4, 7.8, 10.2, 12.6]) out.push([x, z, true]);
  for (const z of [2.5, 13.3, 15.4]) for (const x of [-2.1, 0, 2.1]) out.push([x, z, false]);
  return out;
}

/** The channel lines of a floor: straight runs [x0, z0] to [x1, z1] (axis-aligned). */
export function channelRuns(layout: FloorLayout): [number, number, number, number][] {
  const l = layout.level;
  // Office floors: a square ring over the ring corridor round the Commons.
  if (l >= 1 && l <= 25) {
    const r = 5.4;
    return [
      [-r, -r, r, -r],
      [-r, r, r, r],
      [-r, -r + CHANNEL.width / 2, -r, r - CHANNEL.width / 2],
      [r, -r + CHANNEL.width / 2, r, r - CHANNEL.width / 2],
    ];
  }
  // The lobby: two runs either side of the raft, from the Core to the doors.
  if (l === 0) return [[-4.4, -11.2, -4.4, 13.5], [4.4, -11.2, 4.4, 13.5]];
  // The Game Room is lit by its own pendants, spots and lamps (gameRoomLights), not channels.
  if (l === AMENITY_LEVEL) return [];
  // The Meeting floor: a run down each side of the hall, between the slat ceiling and the side
  // screens (the screens are washed, nothing hangs in front of them), and two down the foyer.
  if (l === MEETING_LEVEL) {
    return [
      [-6.0, 2.2, -6.0, 15.6],
      [6.0, 2.2, 6.0, 15.6],
      [-4.4, -9.4, -4.4, 0.6],
      [4.4, -9.4, 4.4, 0.6],
    ];
  }
  return [[-3.8, -3.6, -3.8, 8.8], [3.8, -3.6, 3.8, 8.8]];
}

const runRect = ([x0, z0, x1, z1]: [number, number, number, number], grow = 0): Rect => {
  const w = CHANNEL.width / 2 + grow;
  return { x0: Math.min(x0, x1) - w, z0: Math.min(z0, z1) - w, x1: Math.max(x0, x1) + w, z1: Math.max(z0, z1) + w };
};

/** The parts [t0, t1] of the segment a-b between `from` and `to` that lie outside rectangle r. */
function outside(ax: number, az: number, bx: number, bz: number, r: Rect, from: number, to: number): [number, number][] {
  // Liang-Barsky: the parameter interval inside r.
  let lo = 0;
  let hi = 1;
  for (const [p, q] of [[-(bx - ax), ax - r.x0], [bx - ax, r.x1 - ax], [-(bz - az), az - r.z0], [bz - az, r.z1 - az]] as const) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return [[from, to]];
      continue;
    }
    const t = q / p;
    if (p < 0) lo = Math.max(lo, t);
    else hi = Math.min(hi, t);
  }
  if (lo >= hi) return [[from, to]];
  return ([[from, Math.min(to, lo)], [Math.max(from, hi), to]] as [number, number][]).filter(([a, b]) => b > a);
}

/** The fixtures of a floor (its plate and clear height). Not cached: the caller caches. */
export function buildFixtures(layout: FloorLayout, plate: Plate, height: number): Fixtures {
  const glow: BufferGeometry[] = [];
  const housing: BufferGeometry[] = [];
  const emitters: Emitter[] = [];
  const lift = liftFrameFor(plate);
  const rafts = raftRects(layout);
  const runs = channelRuns(layout);
  const top = height - 0.002;

  // --- Channels with downlights.
  for (const run of runs) {
    const r = runRect(run);
    housing.push(box(r.x0, r.x1, top - CHANNEL.depth, top, r.z0, r.z1));
    const [x0, z0, x1, z1] = run;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / CHANNEL.pitch));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = x0 + (x1 - x0) * t;
      const z = z0 + (z1 - z0) * t;
      glow.push(new CylinderGeometry(CHANNEL.lamp, CHANNEL.lamp, 0.006, 16).translate(x, top - CHANNEL.depth - 0.003, z));
      emitters.push({ kind: "spot", role: "downlight", at: [x, top - CHANNEL.depth - 0.02, z], dir: [0, -1, 0], angle: 1.6, blend: 0.7, radius: 0.04 });
    }
  }

  // --- Wall-washers over the Core's front flanks: small round lamps tilted toward the slats.
  const { core, recess } = lift;
  const washZ = core.z1 + WASHER.offset;
  for (const s of [-1, 1]) {
    const a = s < 0 ? core.x0 + 0.25 : recess.x1 + 0.4;
    const b = s < 0 ? recess.x0 - 0.4 : core.x1 - 0.25;
    const n = Math.max(1, Math.round((b - a) / 0.6) + 1);
    const r: Rect = { x0: Math.min(a, b) - 0.06, z0: washZ - 0.05, x1: Math.max(a, b) + 0.06, z1: washZ + 0.05 };
    housing.push(box(r.x0, r.x1, top - CHANNEL.depth, top, r.z0, r.z1));
    for (let i = 0; i < n; i++) {
      const x = n === 1 ? (a + b) / 2 : a + ((b - a) * i) / (n - 1);
      glow.push(new CylinderGeometry(0.03, 0.03, 0.006, 12).translate(x, top - CHANNEL.depth - 0.003, washZ));
      emitters.push({ kind: "spot", role: "washer", at: [x, top - CHANNEL.depth - 0.02, washZ], dir: [0, -Math.cos(WASHER.tilt), -Math.sin(WASHER.tilt)], angle: 1.3, blend: 0.8, radius: 0.025 });
    }
  }

  // --- The light slot under the soffit, along its inner edge (not where the Core stands).
  const inner = shrinkOctagon(wallLineCorners(plate), SOFFIT.depth - COVE.inset);
  const y = height - SOFFIT.drop;
  const coreGap = growRect(core, 0.15);
  for (let k = 0; k < 8; k++) {
    const [ax, az] = inner[k];
    const [bx, bz] = inner[(k + 1) % 8];
    const edge = Math.hypot(bx - ax, bz - az);
    const yaw = -Math.atan2(bz - az, bx - ax);
    // Stop short of the corners, where the strips of two faces would cross.
    const end = 0.15 / edge;
    for (const [t0, t1] of outside(ax, az, bx, bz, coreGap, end, 1 - end)) {
      const len = (t1 - t0) * edge;
      if (len <= 0.2) continue;
      const tm = (t0 + t1) / 2;
      const cx = ax + (bx - ax) * tm;
      const cz = az + (bz - az) * tm;
      glow.push(new BoxGeometry(len, 0.006, COVE.width).rotateY(yaw).translate(cx, y - 0.004, cz));
      emitters.push({ kind: "area", role: "cove", at: [cx, y - 0.01, cz], sx: len, sz: COVE.width, yaw });
    }
  }

  // --- The raft glow strips (drawn by the shell): emitters only.
  for (const r of rafts) {
    for (const x of [r.x0 - 0.06, r.x1 + 0.06]) emitters.push({ kind: "area", role: "raft", at: [x, height - 0.03, (r.z0 + r.z1) / 2], sx: 0.04, sz: r.z1 - r.z0, yaw: 0 });
    if (coveAllRound(layout)) {
      for (const z of [r.z0 - 0.06, r.z1 + 0.06]) emitters.push({ kind: "area", role: "raft", at: [(r.x0 + r.x1) / 2, height - 0.03, z], sx: r.x1 - r.x0 + 0.16, sz: 0.04, yaw: 0 });
      // Hidden on top of the raft, round its edge: uplights that wash the ceiling over it.
      const y = height - 0.11;
      for (const z of [r.z0 + 0.4, r.z1 - 0.4]) emitters.push({ kind: "area", role: "uplight", at: [(r.x0 + r.x1) / 2, y, z], sx: r.x1 - r.x0 - 0.8, sz: 0.4, yaw: 0, up: true });
      for (const x of [r.x0 + 0.4, r.x1 - 0.4]) emitters.push({ kind: "area", role: "uplight", at: [x, y, (r.z0 + r.z1) / 2], sx: 0.4, sz: r.z1 - r.z0 - 1.6, yaw: 0, up: true });
    }
  }

  // --- Linear lights on a grid, clear of the Core, the soffit, the rafts and the channels.
  const coreClear = growRect(core, 0.7);
  const raftClear = rafts.map((r) => growRect(r, 0.4));
  // Where nothing may hang (the Meeting floor's hall): the same grid of lights, recessed flush in
  // the ceiling, with no uplight.
  const recessIn = noLinearLights(layout);
  const runClear = runs.map((r) => runRect(r, 0.45));
  const n = Math.ceil(plate.half / FIXTURE.pitchX);
  const L = FIXTURE.length / 2;
  // The Game Room has no office grid: it is lit in pools (gameRoomLights, below).
  for (let i = -n; i <= (layout.level === AMENITY_LEVEL ? -n - 1 : n); i++)
    for (let j = -n; j <= n; j++) {
      const x = i * FIXTURE.pitchX;
      const z = j * FIXTURE.pitchZ + FIXTURE.pitchZ / 2;
      const pts: [number, number][] = [[x - L, z], [x + L, z], [x, z]];
      if (pts.some(([ex, ez]) => !insideOctagon(ex, ez, SOFFIT.depth + 0.5, plate))) continue;
      if (pts.some(([ex, ez]) => rectContains(coreClear, ex, ez))) continue;
      if (raftClear.some((r) => pts.some(([ex, ez]) => rectContains(r, ex, ez)))) continue;
      if (runClear.some((r) => pts.some(([ex, ez]) => rectContains(r, ex, ez)) || (r.x0 > x - L && r.x1 < x + L && r.z0 < z && r.z1 > z))) continue;
      const w = FIXTURE.width / 2;
      // The hall gets its own recessed rows (below).
      if (recessIn.some((r) => pts.some(([ex, ez]) => rectContains(r, ex, ez)))) continue;
      // A slim suspended profile: dark body, glowing underside, two cables; light down and up.
      const yb = height - PENDANT_LINE.drop;
      housing.push(box(x - L, x + L, yb, yb + PENDANT_LINE.body, z - w, z + w));
      glow.push(box(x - L + 0.02, x + L - 0.02, yb - 0.004, yb, z - w + 0.008, z + w - 0.008));
      glow.push(box(x - L + 0.02, x + L - 0.02, yb + PENDANT_LINE.body, yb + PENDANT_LINE.body + 0.003, z - w + 0.012, z + w - 0.012));
      for (const cx of [x - L + 0.25, x + L - 0.25]) housing.push(box(cx - PENDANT_LINE.cable, cx + PENDANT_LINE.cable, yb + PENDANT_LINE.body, top, z - PENDANT_LINE.cable, z + PENDANT_LINE.cable));
      emitters.push({ kind: "area", role: "panel", at: [x, yb - 0.01, z], sx: FIXTURE.length, sz: FIXTURE.width, yaw: 0 });
      emitters.push({ kind: "area", role: "uplight", at: [x, yb + PENDANT_LINE.body + 0.01, z], sx: FIXTURE.length, sz: FIXTURE.width, yaw: 0, up: true });
    }

  // --- Slat screens (the Meeting floor's): a hidden strip on each head rail, washing the ceiling.
  for (const f of layout.features ?? []) {
    if (f.finish !== "slats") continue;
    const alongX = f.rect.x1 - f.rect.x0 >= f.rect.z1 - f.rect.z0;
    const len = (alongX ? f.rect.x1 - f.rect.x0 : f.rect.z1 - f.rect.z0) - 0.2;
    if (len <= 0.3) continue;
    const at: [number, number, number] = [(f.rect.x0 + f.rect.x1) / 2, f.y1 + 0.01, (f.rect.z0 + f.rect.z1) / 2];
    emitters.push({ kind: "area", role: "uplight", at, sx: alongX ? len : 0.08, sz: alongX ? 0.08 : len, yaw: 0, up: true });
  }

  // --- The Game Room's bowling lane: the light strip under the masking unit, shining down on the
  // pin deck (its glowing strip is the lane piece's own, furnitureKit.ts): emitter only.
  for (const p of layout.furniture) {
    if (p.type !== "bowlingLane") continue;
    const yaw = yawOfPlacement(p);
    const local = BOWLING.foulZ - LANE.length - BOWLING.masking.behindHeadPin + 0.25;
    const at: [number, number, number] = [p.x + Math.sin(yaw) * local, BOWLING.masking.y0 - 0.03, p.z + Math.cos(yaw) * local];
    emitters.push({ kind: "area", role: "cove", at, sx: LANE.width + 2 * LANE.gutter, sz: 0.08, yaw });
  }

  // --- The Game Room's lights are its furniture (models, modelKit.ts): emitters only.
  if (layout.level === AMENITY_LEVEL) emitters.push(...gameRoomLights(layout, height));

  // --- Recessed linear lights where nothing may hang: flush in the ceiling, no uplight.
  for (const [x, z, alongZ] of recessedLights(layout)) {
    const [hx, hz] = alongZ ? [FIXTURE.width / 2, L] : [L, FIXTURE.width / 2];
    housing.push(box(x - hx, x + hx, top - 0.004, top, z - hz, z + hz));
    glow.push(box(x - hx + (alongZ ? 0.008 : 0.02), x + hx - (alongZ ? 0.008 : 0.02), top - 0.007, top - 0.004, z - hz + (alongZ ? 0.02 : 0.008), z + hz - (alongZ ? 0.02 : 0.008)));
    emitters.push({ kind: "area", role: "panel", at: [x, top - 0.012, z], sx: 2 * hx, sz: 2 * hz, yaw: 0 });
  }

  return { glow: merge(glow), housing: merge(housing), emitters };
}

/**
 * The Game Room's lights (docs/plans/game-room-v3.md), from its light pieces: each pendant's bulb
 * shining down, the pool table lamp's three bulbs along its bar, each track spot raking 40 degrees
 * toward what it faces (the dartboard, the arcade, the retro corner), and the lamps' warm shades.
 */
export function gameRoomLights(layout: FloorLayout, height: number): Emitter[] {
  const out: Emitter[] = [];
  const down: [number, number, number] = [0, -1, 0];
  for (const p of layout.furniture) {
    const yaw = yawOfPlacement(p);
    const h = FURNITURE_SIZE[p.type].h;
    if (p.type === "pendantLight") out.push({ kind: "spot", role: "pendant", at: [p.x, height - h + 0.14, p.z], dir: down, angle: 2.0, blend: 0.6, radius: 0.05 });
    else if (p.type === "poolLight") {
      // The bar runs along the placement's x (turned by its yaw).
      for (const t of [-0.42, 0, 0.42]) out.push({ kind: "spot", role: "pendant", at: [p.x + Math.cos(yaw) * t, height - h + 0.12, p.z - Math.sin(yaw) * t], dir: down, angle: 1.6, blend: 0.5, radius: 0.06 });
    } else if (p.type === "trackSpot") {
      const tilt = 0.7;
      out.push({ kind: "spot", role: "spot", at: [p.x, height - 0.12, p.z], dir: [Math.sin(yaw) * Math.sin(tilt), -Math.cos(tilt), Math.cos(yaw) * Math.sin(tilt)], angle: 0.75, blend: 0.4, radius: 0.03 });
    } else if (p.type === "brassFloorLamp") out.push({ kind: "spot", role: "lamp", at: [p.x, 1.42, p.z], dir: down, angle: 2.6, blend: 0.8, radius: 0.12 });
    else if (p.type === "bankersLamp") out.push({ kind: "spot", role: "lamp", at: [p.x, FURNITURE_SIZE.antiqueSideTable.h + 0.3, p.z], dir: down, angle: 2.0, blend: 0.8, radius: 0.08 });
  }
  return out;
}
