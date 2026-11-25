// The finishes of a floor's shell, as merged geometries: the linear light fixtures, the soffit
// along the glass, wood slat rafts over the social zones, the corner columns, the Core's cladding
// (wood slats on its front flanks, a dark lining in the door recess, skirting) and the floor
// patches. Imports three but no React, so Node can build them and count triangles. Cached for the
// session per plate and height, or per layout; never disposed (a handful of shapes).
//
// Everything rests on y = 0 (the floor of the level) in HQ-local x, z; the caller lifts it.

import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Shape, ShapeGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { floorPatches, type Finish } from "./floorZones";
import { growRect, insideOctagon, rectContains } from "./geom";
import { type LiftFrame, liftFrameFor } from "./liftFrame";
import { MEETING_CEILING, MEETING_HALL } from "./meetingFloor";
import { COLUMN, columnCentres, CORE_CLADDING } from "./shell";
import { wallLineCorners } from "./panelPosts";
import { MEETING_LEVEL, plateFor, type Plate } from "./specialFloors";
import { boxUV } from "./surfaces";
import type { Feature, FeatureFinish, FloorLayout, Rect } from "./types";

/** The soffit along the glass: how deep it reaches in and how far it drops. */
export const SOFFIT = { depth: 0.8, drop: 0.32 } as const;
/** Linear light fixtures: size and the grid they hang on. */
export const FIXTURE = { length: 1.8, width: 0.07, thickness: 0.03, pitchX: 2.4, pitchZ: 2.4 } as const;
/** Wood slats: width, depth and pitch, for the ceiling rafts and the Core flanks. */
export const SLAT = { width: 0.04, depth: 0.09, pitch: 0.1 } as const;
/** How far below the ceiling a slat raft's slats hang, and so its underside (the slats' depth under that). */
const RAFT_TOP = 0.12;
export const RAFT_UNDERSIDE = RAFT_TOP + SLAT.depth;
const SKIRT = { height: 0.1, proud: 0.012 } as const;

const merge = (parts: BufferGeometry[]): BufferGeometry | null => {
  if (parts.length === 0) return null;
  const soup = parts.map((g) => {
    const s = g.index ? g.toNonIndexed() : g;
    if (s !== g) g.dispose();
    return s;
  });
  const out = mergeGeometries(soup);
  soup.forEach((g) => g.dispose());
  return out;
};

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): BufferGeometry =>
  new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

const features = new WeakMap<FloorLayout, Partial<Record<FeatureFinish, BufferGeometry>>>();

/** A slat screen's battens: width along the screen, depth across it, pitch; its rails and end posts. */
export const SCREEN_SLAT = { width: 0.045, depth: 0.075, pitch: 0.1, rail: 0.07, post: 0.06 } as const;

/**
 * A slat screen (a `slats` feature): upright oak battens between a plinth rail and a head rail,
 * with a post at each end, so light and the room behind show between them.
 */
function slatScreen(f: Feature): BufferGeometry[] {
  const { width, depth, pitch, rail, post } = SCREEN_SLAT;
  const alongX = f.rect.x1 - f.rect.x0 >= f.rect.z1 - f.rect.z0;
  const [a0, a1] = alongX ? [f.rect.x0, f.rect.x1] : [f.rect.z0, f.rect.z1];
  const mid = alongX ? (f.rect.z0 + f.rect.z1) / 2 : (f.rect.x0 + f.rect.x1) / 2;
  const t = (alongX ? f.rect.z1 - f.rect.z0 : f.rect.x1 - f.rect.x0) / 2;
  const piece = (u0: number, u1: number, y0: number, y1: number, half: number) =>
    alongX ? box(u0, u1, y0, y1, mid - half, mid + half) : box(mid - half, mid + half, y0, y1, u0, u1);
  const out = [piece(a0, a1, f.y0, f.y0 + rail, t), piece(a0, a1, f.y1 - rail, f.y1, t), piece(a0, a0 + post, f.y0, f.y1, t), piece(a1 - post, a1, f.y0, f.y1, t)];
  const inner = a1 - a0 - 2 * post;
  const n = Math.max(0, Math.floor((inner - width) / pitch));
  const start = a0 + post + (inner - n * pitch) / 2;
  for (let i = 0; i <= n; i++) {
    const u = start + i * pitch;
    if (u - width / 2 < a0 + post || u + width / 2 > a1 - post) continue;
    out.push(piece(u - width / 2, u + width / 2, f.y0 + rail, f.y1 - rail, depth / 2));
  }
  return out;
}

/**
 * The layout's feature walls and displays, one merged geometry per finish (UVs in metres, so the
 * plaster's grain keeps its scale). Empty when the layout has none.
 */
export function featureGeometry(layout: FloorLayout): Partial<Record<FeatureFinish, BufferGeometry>> {
  const hit = features.get(layout);
  if (hit) return hit;
  const groups = new Map<FeatureFinish, BufferGeometry[]>();
  for (const f of layout.features ?? []) {
    const list = groups.get(f.finish) ?? [];
    if (f.finish === "slats") list.push(...slatScreen(f));
    else list.push(box(f.rect.x0, f.rect.x1, f.y0, f.y1, f.rect.z0, f.rect.z1));
    groups.set(f.finish, list);
  }
  const out: Partial<Record<FeatureFinish, BufferGeometry>> = {};
  for (const [finish, parts] of groups) {
    const g = merge(parts);
    if (g) out[finish] = boxUV(g);
  }
  features.set(layout, out);
  return out;
}

/**
 * Rectangles under the slat rafts (no light fixtures there: the rafts carry their own glow).
 * `tower` is a department tower's plate: its rafts follow its own Core and glass. Without it the
 * layout is the HQ's, whose plate follows from the level.
 */
export function raftRects(layout: FloorLayout, tower?: Plate): Rect[] {
  if (tower) return towerRafts(layout.level, tower);
  const lift = liftFrameFor(plateOf(layout));
  if (layout.level === 0) return [{ x0: -3.2, z0: lift.core.z1 + 0.6, x1: 3.2, z1: 13.5 }];
  if (layout.level === 27) return [{ x0: -3.0, z0: 4.0, x1: 3.0, z1: 8.6 }];
  if (layout.level === MEETING_LEVEL) return [MEETING_CEILING];
  if (layout.level === 26) return [{ x0: -3.4, z0: -2.6, x1: 3.4, z1: 4.0 }];
  return [
    { x0: -3.6, z0: lift.core.z1 + 0.5, x1: 3.6, z1: -6.8 },
    { x0: -3.8, z0: -3.8, x1: 3.8, z1: 3.8 },
  ];
}

/** Gap between a raft and the Core's front, and between a raft and the soffit along the glass. */
const RAFT_CLEAR = { core: 0.6, soffit: 0.8 } as const;

/**
 * A department tower's rafts, on its own (smaller) plate: in the lobby over the walk from the
 * doors to the lift, on a studio floor over the middle. Never into the Core or the soffit.
 */
function towerRafts(level: number, plate: Plate): Rect[] {
  const core = liftFrameFor(plate).core;
  const front = plate.half - SOFFIT.depth - RAFT_CLEAR.soffit;
  if (level === 0) return [{ x0: -3.2, z0: core.z1 + RAFT_CLEAR.core, x1: 3.2, z1: Math.min(13.5, front) }];
  return [{ x0: -3.8, z0: Math.max(-3.8, core.z1 + RAFT_CLEAR.core), x1: 3.8, z1: Math.min(3.8, front) }];
}

const plateOf = (layout: FloorLayout): Plate => plateFor(layout.level);

/**
 * Where a floor hangs no suspended linear lights: the Meeting floor's hall, so nothing hangs in
 * front of its screens (the slat ceiling's coves and the downlight channels light it).
 */
export function noLinearLights(layout: FloorLayout, tower?: Plate): Rect[] {
  return !tower && layout.level === MEETING_LEVEL ? [growRect(MEETING_HALL, 0.3)] : [];
}

/** Whether a floor's rafts have their light cove on all four sides (else only along the long edges). */
export const coveAllRound = (layout: FloorLayout, tower?: Plate): boolean => !tower && layout.level === MEETING_LEVEL;

const lights = new Map<string, BufferGeometry | null>();

/**
 * The light fixtures of a floor: slim linear lights in rows across the ceiling, clear of the
 * Core, the soffit and the rafts. One merged geometry, its bottom face at y = height. `tower` as
 * for `raftRects`.
 */
export function fixtureGeometry(layout: FloorLayout, height: number, tower?: Plate): BufferGeometry | null {
  const plate = tower ?? plateOf(layout);
  const key = `${plate.id}:${layout.level}:${layout.seed}:${height}`;
  if (lights.has(key)) return lights.get(key) ?? null;
  const core = growRect(liftFrameFor(plate).core, 0.7);
  const rafts = [...raftRects(layout, tower).map((r) => growRect(r, 0.4)), ...noLinearLights(layout, tower)];
  const parts: BufferGeometry[] = [];
  const n = Math.ceil(plate.half / FIXTURE.pitchX);
  const L = FIXTURE.length / 2;
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const x = i * FIXTURE.pitchX;
      const z = j * FIXTURE.pitchZ + FIXTURE.pitchZ / 2;
      const ends: [number, number][] = [[x - L, z], [x + L, z]];
      if (ends.some(([ex, ez]) => !insideOctagon(ex, ez, SOFFIT.depth + 0.5, plate))) continue;
      if (ends.some(([ex, ez]) => rectContains(core, ex, ez)) || rectContains(core, x, z)) continue;
      if (rafts.some((r) => rectContains(r, x, z) || ends.some(([ex, ez]) => rectContains(r, ex, ez)))) continue;
      parts.push(box(x - L, x + L, height - FIXTURE.thickness, height - 0.002, z - FIXTURE.width / 2, z + FIXTURE.width / 2));
    }
  const g = merge(parts);
  lights.set(key, g);
  return g;
}

const soffits = new Map<string, BufferGeometry>();

/** The soffit: a dropped band along the glass with a fascia on its inner edge. */
export function soffitGeometry(plate: Plate, height: number): BufferGeometry {
  const key = `${plate.id}:${height}`;
  const hit = soffits.get(key);
  if (hit) return hit;
  const outer = wallLineCorners(plate);
  // The inner edge: each straight face moves in by the depth; the corners follow (same octagon,
  // shrunk), built from the wall line corners scaled about the centre per edge pair.
  const inner = shrinkOctagon(outer, SOFFIT.depth);
  // Shape coordinates are (x, z): a ShapeGeometry (always facing +z) turned by +90 degrees about x
  // lies at y = 0 with its face down and z unchanged.
  const shape = new Shape();
  shape.moveTo(outer[0][0], outer[0][1]);
  for (const p of outer.slice(1)) shape.lineTo(p[0], p[1]);
  shape.closePath();
  const hole = new Shape();
  hole.moveTo(inner[0][0], inner[0][1]);
  for (const p of inner.slice(1)) hole.lineTo(p[0], p[1]);
  hole.closePath();
  shape.holes.push(hole);
  const y = height - SOFFIT.drop;
  const under = new ShapeGeometry(shape).rotateX(Math.PI / 2).translate(0, y, 0);
  const parts: BufferGeometry[] = [under];
  for (let k = 0; k < 8; k++) {
    const [ax, az] = inner[k];
    const [bx, bz] = inner[(k + 1) % 8];
    const len = Math.hypot(bx - ax, bz - az);
    parts.push(new BoxGeometry(len, SOFFIT.drop, 0.02).rotateY(-Math.atan2(bz - az, bx - ax)).translate((ax + bx) / 2, y + SOFFIT.drop / 2, (az + bz) / 2));
  }
  const g = merge(parts)!;
  soffits.set(key, g);
  return g;
}

/** The octagon `corners` moved in by `d` on every edge. */
export function shrinkOctagon(corners: [number, number][], d: number): [number, number][] {
  // Each corner sits where its two edges, each moved in by d, meet.
  const n = corners.length;
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const p = corners[(k + n - 1) % n];
    const c = corners[k];
    const q = corners[(k + 1) % n];
    const inward = (a: [number, number], b: [number, number]): [number, number] => {
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const l = Math.hypot(dx, dz);
      return [-dz / l, dx / l];
    };
    const n1 = inward(p, c);
    const n2 = inward(c, q);
    // Intersection of the two moved lines through c: c + t*(n1 + n2) with t such that the
    // distance to each line is d: t = d / (1 + n1 . n2).
    const t = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    out.push([c[0] + (n1[0] + n2[0]) * t, c[1] + (n1[1] + n2[1]) * t]);
  }
  return out;
}

const raftCache = new WeakMap<FloorLayout, { slats: BufferGeometry | null; glow: BufferGeometry | null }>();

/**
 * Wood slat rafts hung under the ceiling over the social zones: slats along z on a dark backing,
 * with a slim warm glow strip along each long edge. Slats carry UVs in metres (oak veneer).
 */
export function raftGeometry(layout: FloorLayout, height: number, tower?: Plate): { slats: BufferGeometry | null; glow: BufferGeometry | null } {
  const hit = raftCache.get(layout);
  if (hit) return hit;
  const slats: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];
  const y1 = height - RAFT_TOP;
  const y0 = height - RAFT_UNDERSIDE;
  for (const r of raftRects(layout, tower)) {
    for (let x = r.x0 + SLAT.width / 2; x <= r.x1 - SLAT.width / 2 + 1e-9; x += SLAT.pitch) {
      slats.push(box(x - SLAT.width / 2, x + SLAT.width / 2, y0, y1, r.z0, r.z1));
    }
    // Two cross battens tying the slats, and the glow strips along the long edges.
    for (const z of [r.z0 + 0.3, r.z1 - 0.3]) slats.push(box(r.x0, r.x1, y1, y1 + 0.04, z - 0.03, z + 0.03));
    for (const x of [r.x0 - 0.06, r.x1 + 0.06]) glow.push(box(x - 0.02, x + 0.02, height - 0.02, height - 0.002, r.z0, r.z1));
    if (coveAllRound(layout, tower)) for (const z of [r.z0 - 0.06, r.z1 + 0.06]) glow.push(box(r.x0 - 0.08, r.x1 + 0.08, height - 0.02, height - 0.002, z - 0.02, z + 0.02));
  }
  const out = { slats: slats.length ? boxUV(merge(slats)!) : null, glow: merge(glow) };
  raftCache.set(layout, out);
  return out;
}

const columns = new Map<string, BufferGeometry>();

export function columnGeometry(plate: Plate, height: number): BufferGeometry {
  const key = `${plate.id}:${height}`;
  const hit = columns.get(key);
  if (hit) return hit;
  const parts = columnCentres(plate).map(({ x, z, yaw }) =>
    new BoxGeometry(COLUMN.size, height, COLUMN.size).rotateY(yaw).translate(x, height / 2, z),
  );
  const g = merge(parts)!;
  columns.set(key, g);
  return g;
}

export type CoreCladding = {
  /** Vertical oak slats on the two front flanks of the Core. */
  slats: BufferGeometry;
  /** Dark parts: the slat backing, the door recess lining, the bulkhead over the recess, skirting. */
  dark: BufferGeometry;
  /** The metal portal frame round the recess. */
  frame: BufferGeometry;
};

const cladding = new Map<string, CoreCladding>();

/** The Core's cladding for a plate and a clear height. */
export function coreCladding(plate: Plate, height: number, doorTop: number): CoreCladding {
  const key = `${plate.id}:${height}:${doorTop}`;
  const hit = cladding.get(key);
  if (hit) return hit;
  const f: LiftFrame = liftFrameFor(plate);
  const { core, recess, cabinFrontZ, doorHalf } = f;
  const front = core.z1;
  const slats: BufferGeometry[] = [];
  const dark: BufferGeometry[] = [];
  const frame: BufferGeometry[] = [];
  const top = height - 0.002;
  for (const s of [-1, 1]) {
    // Flank from the recess edge to the Core's side.
    const a = s < 0 ? core.x0 : recess.x1 + 0.14;
    const b = s < 0 ? recess.x0 - 0.14 : core.x1;
    dark.push(box(a, b, SKIRT.height, top, front, front + CORE_CLADDING.backing));
    for (let x = a + SLAT.width / 2 + 0.02; x <= b - SLAT.width / 2 - 0.02 + 1e-9; x += SLAT.pitch * 0.8) {
      slats.push(box(x - SLAT.width / 2, x + SLAT.width / 2, SKIRT.height + 0.02, top, front + CORE_CLADDING.backing, front + CORE_CLADDING.depth));
    }
    // Skirting along the flank front and the Core's side face.
    dark.push(box(a, b, 0, SKIRT.height, front, front + CORE_CLADDING.depth));
    const sx = s < 0 ? core.x0 - SKIRT.proud : core.x1;
    dark.push(box(sx, sx + SKIRT.proud, 0, SKIRT.height, core.z0, front + CORE_CLADDING.depth));
    // The portal frame: a jamb on each side of the recess, proud of the slats.
    const jx = s < 0 ? recess.x0 : recess.x1;
    frame.push(box(jx - 0.14 * (s < 0 ? 1 : 0), jx + 0.14 * (s < 0 ? 0 : 1), 0, top, front - 0.02, front + 0.07));
    // Recess side wall lining.
    const lx = s < 0 ? recess.x0 : recess.x1 - 0.015;
    dark.push(box(lx, lx + 0.015, 0, top, cabinFrontZ, front));
    // Recess back wall lining, either side of the doors.
    const d0 = s < 0 ? recess.x0 + 0.015 : doorHalf + 0.08;
    const d1 = s < 0 ? -doorHalf - 0.08 : recess.x1 - 0.015;
    dark.push(box(d0, d1, 0, top, cabinFrontZ, cabinFrontZ + 0.015));
  }
  // The bulkhead over the recess, from the top of the doors to the ceiling, and the frame's head.
  dark.push(box(recess.x0, recess.x1, doorTop + 0.35, top, front - 0.18, front - 0.02));
  dark.push(box(-doorHalf - 0.08, doorHalf + 0.08, doorTop, top, cabinFrontZ, cabinFrontZ + 0.015));
  frame.push(box(recess.x0 - 0.14, recess.x1 + 0.14, doorTop + 0.35, doorTop + 0.45, front - 0.02, front + 0.07));
  const out = { slats: boxUV(merge(slats)!), dark: merge(dark)!, frame: merge(frame)! };
  cladding.set(key, out);
  return out;
}

const patches = new WeakMap<FloorLayout, Partial<Record<Finish, BufferGeometry>>>();

/**
 * The floor patches of a layout, one merged geometry per finish, facing up at y = 0 with UVs in
 * metres (x, -z).
 */
export function patchGeometry(layout: FloorLayout): Partial<Record<Finish, BufferGeometry>> {
  const hit = patches.get(layout);
  if (hit) return hit;
  const by = new Map<Finish, BufferGeometry[]>();
  for (const p of floorPatches(layout)) {
    const shape = new Shape();
    shape.moveTo(p.polygon[0][0], -p.polygon[0][1]);
    for (const q of p.polygon.slice(1)) shape.lineTo(q[0], -q[1]);
    shape.closePath();
    const g = new ShapeGeometry(shape).rotateX(-Math.PI / 2);
    const list = by.get(p.finish) ?? [];
    list.push(g);
    by.set(p.finish, list);
  }
  const out: Partial<Record<Finish, BufferGeometry>> = {};
  for (const [finish, list] of by) {
    const g = merge(list);
    if (g) out[finish] = g;
  }
  patches.set(layout, out);
  return out;
}

/** A plain quad helper for tests and callers that need an empty geometry. */
export const EMPTY = new BufferGeometry().setAttribute("position", new Float32BufferAttribute([], 3));

const coreBodies = new Map<string, BufferGeometry>();

/** The Core's blocks (from `coreBlockers`) as one merged geometry, resting on y = 0. */
export function coreGeometry(plate: Plate, blocks: readonly { rect: Rect; height: number }[]): BufferGeometry {
  const key = `${plate.id}:${blocks[0]?.height ?? 0}`;
  const hit = coreBodies.get(key);
  if (hit) return hit;
  const g = merge(blocks.map(({ rect, height }) => box(rect.x0, rect.x1, 0, height, rect.z0, rect.z1)))!;
  coreBodies.set(key, g);
  return g;
}
