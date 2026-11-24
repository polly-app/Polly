// The HQ plaza, laid out in the HQ's own frame (x across the front, +z out of the main door, y up
// from the forecourt paving). Pure and seeded: the same plaza on every launch, and tests can check
// it without a renderer. Buildings.tsx turns it into geometry (buildPlaza.ts), Trees.tsx draws its
// trees, PlazaPaving.tsx draws its paths.
//
// Zones, from the tower out:
//  - Entrance plaza (raised, z 16 to 30): planters with benches facing each other across the
//    main path, pots by the door, two feature trees with uplights, flag poles, bins.
//  - Forecourt sides: bike racks by the side doors.
//  - Inner ring (r 25.6 to 30.2): raised planting beds between the spurs to the doors and avenues.
//  - Ring path (r 31.5 to 35.5): a darker paved ring with lamps and benches on its outer edge.
//  - Outer ring: the fountain (front right, off the door axis), a tree-surround seating group
//    (front left), two bench-pair groups at the sides, the ring of planter trees (r 43.5) and lamps.
//  - Main path: from the entrance plaza straight to the front avenue, with bollard lights and a
//    planted bed on each side, and the monument sign at the avenue mouth.
// The door, the main path, the spawn point, the ring path and the avenue mouths stay clear.

import { AVENUE_ANGLES, PLAZA_RADIUS, ROAD_WIDTH, SIDEWALK } from "../island";
import { mulberry32 } from "../noise";

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** The HQ lot, as much of it as the layout needs (see city.ts). */
export type HqFrame = { ry: number; w: number; d: number; front: number; plazaW: number };

/** Level of the plaza disc relative to the forecourt paving (Roads.tsx draws it 9 cm lower). */
export const DISC_Y = -0.09;
/** Height of the planting-bed kerbs above the paving they stand on (above the knee probe). */
export const KERB_H = 0.52;
export const RING_PATH = { r0: 31.5, r1: 35.5 } as const;
export const MAIN_PATH_HALF = 3.5;
/** Where the main path ends at the front avenue (the avenue's sidewalk half-width). */
export const AVENUE_HALF = ROAD_WIDTH / 2 + SIDEWALK;

export type ItemKind =
  | "bench"
  | "hedgePlanter"
  | "pot"
  | "treePlanter"
  | "roundPlanter"
  | "flowerPlanter"
  | "uplight"
  | "flag"
  | "bin"
  | "bikeRack"
  | "bollardLight"
  | "lamp"
  | "wayfinding"
  | "monument"
  | "fountain";

/**
 * Something standing on the plaza. (x, z) is its centre, ry turns its local +z (its front) to
 * (sin ry, cos ry), y is the level it stands on. hx and hz are the half-sizes of its footprint
 * along its own x and z (the box the tests check for overlaps).
 */
export type Item = { kind: ItemKind; x: number; z: number; y: number; ry: number; hx: number; hz: number; variant: number };

/** Kinds with a round footprint of radius hx (overlap tests use the circle, not its box). */
const ROUND = new Set<ItemKind>(["fountain", "roundPlanter", "pot", "bin", "lamp", "bollardLight", "flag", "uplight"]);

/** A raised planting bed: an annular sector (angles in radians, counter-clockwise) or a rectangle. */
export type Bed =
  | { shape: "sector"; r0: number; r1: number; a0: number; a1: number }
  | { shape: "rect"; x0: number; x1: number; z0: number; z1: number };

export type PlantKind = "hedge" | "shrub" | "bloom" | "grass";
/** A plant in a bed: base at (x, y, z), unit plant scaled by (s, sy, s). `petal` picks a bloom colour. */
export type Plant = { kind: PlantKind; x: number; y: number; z: number; s: number; sy: number; ry: number; petal: number };

export type TreeSpecies = "leafy" | "gleditsia_1" | "gleditsia_5";
/** A real tree (Trees.tsx), standing at (x, y, z) in the HQ frame. */
export type PlazaTree = { x: number; y: number; z: number; species: TreeSpecies; s: number };

/** An area that must stay clear of anything solid. */
export type Zone =
  | { name: string; shape: "rect"; x0: number; x1: number; z0: number; z1: number }
  | { name: string; shape: "circle"; x: number; z: number; r: number }
  | { name: string; shape: "ring"; r0: number; r1: number }
  /** A strip of half-width `half` along the unit direction (ux, uz), from r0 to r1 from the centre. */
  | { name: string; shape: "strip"; ux: number; uz: number; half: number; r0: number; r1: number };

export type PlazaLayout = {
  items: Item[];
  beds: Bed[];
  plants: Plant[];
  trees: PlazaTree[];
  clear: Zone[];
  /** Directions of the avenues in the HQ frame (unit vectors), the front one first. */
  avenues: [number, number][];
  spawn: [number, number];
};

/** Number of bloom colours `Plant.petal` indexes (see Planting.tsx). */
export const PETALS = 5;

// ---------------------------------------------------------------------------
// Geometry helpers

/** Corners of an item's footprint, in the HQ frame. */
export function corners(it: Pick<Item, "x" | "z" | "ry" | "hx" | "hz">): [number, number][] {
  const c = Math.cos(it.ry);
  const s = Math.sin(it.ry);
  // Local x maps to (cos ry, -sin ry), local z to (sin ry, cos ry).
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => [it.x + c * a * it.hx + s * b * it.hz, it.z - s * a * it.hx + c * b * it.hz]);
}

/** Whether a circle overlaps a footprint box. */
function boxCircle(box: Item, cx: number, cz: number, r: number): boolean {
  const dx = cx - box.x;
  const dz = cz - box.z;
  const c = Math.cos(box.ry);
  const s = Math.sin(box.ry);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const qx = Math.max(-box.hx, Math.min(box.hx, lx));
  const qz = Math.max(-box.hz, Math.min(box.hz, lz));
  return Math.hypot(lx - qx, lz - qz) < r;
}

/** Whether two footprints overlap, grown by `margin` (circles for round kinds, else two boxes). */
export function overlaps(a: Item, b: Item, margin = 0): boolean {
  const ra = ROUND.has(a.kind);
  const rb = ROUND.has(b.kind);
  if (ra && rb) return Math.hypot(a.x - b.x, a.z - b.z) < a.hx + b.hx + margin;
  if (ra) return boxCircle(b, a.x, a.z, a.hx + margin);
  if (rb) return boxCircle(a, b.x, b.z, b.hx + margin);
  const ga = { ...a, hx: a.hx + margin / 2, hz: a.hz + margin / 2 };
  const gb = { ...b, hx: b.hx + margin / 2, hz: b.hz + margin / 2 };
  const pa = corners(ga);
  const pb = corners(gb);
  for (const it of [ga, gb]) {
    for (const [ax, az] of [
      [Math.cos(it.ry), -Math.sin(it.ry)],
      [Math.sin(it.ry), Math.cos(it.ry)],
    ]) {
      const proj = (ps: [number, number][]) => ps.map(([x, z]) => x * ax + z * az);
      const qa = proj(pa);
      const qb = proj(pb);
      if (Math.max(...qa) <= Math.min(...qb) || Math.max(...qb) <= Math.min(...qa)) return false;
    }
  }
  return true;
}

/** Whether a point lies inside a clear zone. */
export function inZone(z: Zone, x: number, y: number): boolean {
  switch (z.shape) {
    case "rect":
      return x >= z.x0 && x <= z.x1 && y >= z.z0 && y <= z.z1;
    case "circle":
      return Math.hypot(x - z.x, y - z.z) <= z.r;
    case "ring": {
      const r = Math.hypot(x, y);
      return r >= z.r0 && r <= z.r1;
    }
    case "strip": {
      const along = x * z.ux + y * z.uz;
      const across = Math.abs(-x * z.uz + y * z.ux);
      return along >= z.r0 && along <= z.r1 && across <= z.half;
    }
  }
}

/** Whether an item's footprint reaches into a clear zone (corners, edge midpoints and centre). */
export function itemInZone(it: Item, z: Zone): boolean {
  const pts = corners(it);
  const probe: [number, number][] = [[it.x, it.z], ...pts];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % 4];
    for (let t = 0.25; t < 1; t += 0.25) probe.push([ax + (bx - ax) * t, az + (bz - az) * t]);
  }
  return probe.some(([x, y]) => inZone(z, x, y));
}

/** Whether (x, z) lies inside a bed. */
export function inBed(b: Bed, x: number, z: number): boolean {
  if (b.shape === "rect") return x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
  const r = Math.hypot(x, z);
  if (r < b.r0 || r > b.r1) return false;
  const a = (Math.atan2(z, x) - b.a0 + TAU * 2) % TAU;
  return a <= b.a1 - b.a0;
}

// ---------------------------------------------------------------------------
// Layout

/** The HQ-frame unit direction of a world angle on the island (the avenues). */
function localDir(hq: HqFrame, worldAngle: number): [number, number] {
  const dx = Math.cos(worldAngle);
  const dz = Math.sin(worldAngle);
  const c = Math.cos(hq.ry);
  const s = Math.sin(hq.ry);
  return [c * dx - s * dz, s * dx + c * dz];
}

const angleOf = (x: number, z: number) => (Math.atan2(z, x) + TAU) % TAU;

export function plazaLayout(hq: HqFrame): PlazaLayout {
  const r = mulberry32(5150);
  const half = hq.d / 2;
  const hw = hq.w / 2;
  const pw = hq.plazaW / 2;
  const z1 = half + hq.front; // front edge of the raised entrance plaza
  const spawn: [number, number] = [0, half + 8];
  const avenues = AVENUE_ANGLES.map((a) => localDir(hq, a));
  const items: Item[] = [];
  const beds: Bed[] = [];
  const plants: Plant[] = [];
  const trees: PlazaTree[] = [];

  // What stays clear. The front avenue continues the main path, so its strip starts at the rim.
  const clear: Zone[] = [
    { name: "door and main path", shape: "rect", x0: -4.5, x1: 4.5, z0: half - 0.5, z1: PLAZA_RADIUS + 1 },
    { name: "spawn", shape: "circle", x: spawn[0], z: spawn[1], r: 2.5 },
    { name: "ring path", shape: "ring", r0: RING_PATH.r0, r1: RING_PATH.r1 },
    { name: "right side door", shape: "rect", x0: hw, x1: RING_PATH.r0, z0: -2.5, z1: 2.5 },
    { name: "left side door", shape: "rect", x0: -RING_PATH.r0, x1: -hw, z0: -2.5, z1: 2.5 },
    { name: "loading dock", shape: "rect", x0: -hq.w / 5 - 3.2, x1: -hq.w / 5 + 3.2, z0: -RING_PATH.r0, z1: -half },
    ...avenues.map(([ux, uz], i): Zone => ({
      name: `avenue ${i}`,
      shape: "strip",
      ux,
      uz,
      half: AVENUE_HALF + 1.5,
      r0: i === 0 ? 45 : RING_PATH.r1,
      r1: PLAZA_RADIUS + 2,
    })),
  ];

  const add = (kind: ItemKind, x: number, z: number, y: number, ry: number, hx: number, hz: number, variant = 0) => {
    const it: Item = { kind, x, z, y, ry, hx, hz, variant };
    items.push(it);
    return it;
  };
  /** Adds an item only where it is clear of the zones and of everything placed so far. */
  const tryAdd = (kind: ItemKind, x: number, z: number, y: number, ry: number, hx: number, hz: number, margin: number) => {
    const it: Item = { kind, x, z, y, ry, hx, hz, variant: 0 };
    if (Math.hypot(x, z) + Math.max(hx, hz) > PLAZA_RADIUS - 0.5) return null;
    if (clear.some((zone) => itemInZone(it, zone))) return null;
    if (items.some((o) => overlaps(o, it, margin))) return null;
    if (beds.some((b) => corners(it).some(([px, pz]) => inBed(b, px, pz)) || inBed(b, x, z))) return null;
    items.push(it);
    return it;
  };
  const BENCH = { hx: 0.98, hz: 0.33 };
  const facing = (fromX: number, fromZ: number, toX: number, toZ: number) => Math.atan2(toX - fromX, toZ - fromZ);

  // --- Entrance plaza (raised, y = 0) -------------------------------------------------------
  const hedgeZ = (half + 6 + z1 - 1.4) / 2;
  for (const s of [-1, 1]) {
    add("hedgePlanter", s * 8.45, hedgeZ, 0, 0, 0.7, (z1 - 1.4 - (half + 6)) / 2);
    // Benches against each planter, facing across the main path: two on the left, one on the
    // right, where the scooter dock stands in front of the planter's outer end.
    for (const dz of s > 0 ? [-1.25, 1.25] : [-1.25]) add("bench", s * 7.05, hedgeZ + dz, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2, BENCH.hx, BENCH.hz);
    // Pots by the door, outside the canopy columns.
    add("pot", s * 7.35, half + 1.7, 0, 0, 0.48, 0.48, 0);
    add("pot", s * 7.35, half + 4.3, 0, 0, 0.42, 0.42, 1);
    // Feature trees in planters, lit from below.
    const tx = s * (pw - 2.6);
    const tz = half + 4.0;
    add("treePlanter", tx, tz, 0, 0, 1.15, 1.15);
    trees.push({ x: tx, y: 0.4, z: tz, species: "leafy", s: 0.72 });
    add("uplight", tx - s * 1.65, tz, 0, 0, 0.16, 0.16);
    add("uplight", tx, tz + 1.65, 0, 0, 0.16, 0.16);
    add("bin", s * 10.0, hedgeZ - 2.4, 0, 0, 0.27, 0.27);
    // A line of flags along the entrance plaza's side edge, flying outward.
    for (let i = 0; i < 3; i++) add("flag", s * (pw - 1.1), half + 6.6 + i * 1.7, 0, 0, 0.18, 0.18, i);
    // Bike racks on the forecourt by the side doors, and hedges along the sides behind them.
    add("bikeRack", s * (hw + 2.6), 7.5, 0, Math.PI / 2, 2.1, 0.5);
    add("bin", s * (hw + 2.6), 11.2, 0, 0, 0.27, 0.27);
    add("hedgePlanter", s * (hw + 2.5), -8.25, 0, 0, 0.6, 4.75, s > 0 ? 1 : 0);
  }
  add("hedgePlanter", hq.w / 4, -(half + 2.5), 0, 0, (hw - 3) / 2, 0.6, 1);

  // --- Main path ------------------------------------------------------------------------------
  for (const s of [-1, 1]) {
    for (const z of [z1 + 0.6, 37.2, 40.4, 43.6]) add("bollardLight", s * 4.75, z, DISC_Y, 0, 0.11, 0.11);
    beds.push({ shape: "rect", x0: s > 0 ? 5.2 : -10.8, x1: s > 0 ? 10.8 : -5.2, z0: 36.6, z1: 44.4 });
  }
  add("monument", -9.9, 47.0, DISC_Y, 0, 1.5, 0.36);
  add("wayfinding", -6.0, 36.05, DISC_Y, 0, 0.32, 0.1);

  // --- Fountain and the seating groups -------------------------------------------------------
  const fountain = { x: 17.5, z: 40.0 };
  add("fountain", fountain.x, fountain.z, DISC_Y, 0, 4.1, 4.1);
  for (const deg of [215, 300]) {
    const bx = fountain.x + Math.cos(deg * DEG) * 6.0;
    const bz = fountain.z + Math.sin(deg * DEG) * 6.0;
    add("bench", bx, bz, DISC_Y, facing(bx, bz, fountain.x, fountain.z), BENCH.hx, BENCH.hz);
  }
  add("lamp", fountain.x + Math.cos(120 * DEG) * 5.7, fountain.z + Math.sin(120 * DEG) * 5.7, DISC_Y, 0, 0.2, 0.2);
  add("bin", fountain.x + Math.cos(257 * DEG) * 6.3, fountain.z + Math.sin(257 * DEG) * 6.3, DISC_Y, 0, 0.27, 0.27);

  // Front left: benches around a raised round planter with a tree, facing out.
  const grove = { x: -17.5, z: 40.0 };
  add("roundPlanter", grove.x, grove.z, DISC_Y, 0, 1.6, 1.6);
  trees.push({ x: grove.x, y: DISC_Y + 0.55, z: grove.z, species: "leafy", s: 0.6 });
  for (const deg of [45, 135, 225, 315]) {
    const bx = grove.x + Math.cos(deg * DEG) * 2.3;
    const bz = grove.z + Math.sin(deg * DEG) * 2.3;
    add("bench", bx, bz, DISC_Y, facing(grove.x, grove.z, bx, bz), BENCH.hx, BENCH.hz);
  }
  add("lamp", grove.x + Math.cos(20 * DEG) * 4.6, grove.z + Math.sin(20 * DEG) * 4.6, DISC_Y, 0, 0.2, 0.2);
  add("bin", grove.x + Math.cos(250 * DEG) * 4.0, grove.z + Math.sin(250 * DEG) * 4.0, DISC_Y, 0, 0.27, 0.27);

  // The sides: a pair of benches facing each other across a flower planter, a lamp behind.
  for (const deg of [13, 167]) {
    const a = deg * DEG;
    const cx = Math.cos(a) * 40;
    const cz = Math.sin(a) * 40;
    const tx = -Math.sin(a);
    const tz = Math.cos(a);
    add("flowerPlanter", cx, cz, DISC_Y, Math.PI / 2 - a, 0.82, 0.82);
    for (const s of [-1, 1]) {
      const bx = cx + tx * s * 1.9;
      const bz = cz + tz * s * 1.9;
      add("bench", bx, bz, DISC_Y, facing(bx, bz, cx, cz), BENCH.hx, BENCH.hz);
    }
    add("lamp", cx + Math.cos(a) * 2.4, cz + Math.sin(a) * 2.4, DISC_Y, 0, 0.2, 0.2);
    add("bin", cx + tx * 3.3, cz + tz * 3.3, DISC_Y, 0, 0.27, 0.27);
  }

  // --- Ring of planter trees ------------------------------------------------------------------
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    const [x, z] = [Math.cos(a) * 43.5, Math.sin(a) * 43.5];
    const open = avenues.some(([ux, uz]) => Math.abs(Math.atan2(ux * z - uz * x, ux * x + uz * z)) < 0.24);
    if (open) continue;
    const it = tryAdd("treePlanter", x, z, DISC_Y, 0, 1.15, 1.15, 1.0);
    if (!it) continue;
    trees.push({ x, y: DISC_Y + 0.4, z, species: i % 2 === 0 ? "leafy" : "gleditsia_1", s: i % 2 === 0 ? 0.56 : 0.62 });
  }

  // --- Inner planting beds, between the spurs ----------------------------------------------
  const spurs: [number, number][] = [
    [-9, 9],
    [171, 189],
    [252, 270], // loading dock, measured below
  ];
  const dock = angleOf(-hq.w / 5, -27.9) / DEG;
  spurs[2] = [dock - 11, dock + 11];
  for (const [ux, uz] of avenues.slice(1)) {
    const a = angleOf(ux, uz) / DEG;
    spurs.push([a - 9, a + 9]);
  }
  // The entrance plaza covers the front: a bed's inner corner must clear its side edge.
  const BED = { r0: 25.6, r1: 30.2 };
  const front = Math.acos((pw + 1) / BED.r0) / DEG;
  spurs.push([front, 180 - front]);
  spurs.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < spurs.length; i++) {
    const a0 = spurs[i][1];
    const a1 = i + 1 < spurs.length ? spurs[i + 1][0] : spurs[0][0] + 360;
    if (a1 - a0 < 11) continue;
    // Inset from the spur edges by the kerb, so a bed never pokes into a path.
    beds.push({ shape: "sector", r0: BED.r0, r1: BED.r1, a0: a0 * DEG, a1: a1 * DEG });
  }

  // --- Lamps and benches around the ring path --------------------------------------------
  for (const deg of [32, 148, 238, 285, 350]) {
    const a = deg * DEG;
    const bx = Math.cos(a) * (RING_PATH.r1 + 1.25);
    const bz = Math.sin(a) * (RING_PATH.r1 + 1.25);
    if (tryAdd("bench", bx, bz, DISC_Y, facing(bx, bz, 0, 0), BENCH.hx, BENCH.hz, 0.6) && deg % 2 === 0)
      tryAdd("bin", bx - Math.sin(a) * 1.55, bz + Math.cos(a) * 1.55, DISC_Y, 0, 0.27, 0.27, 0.3);
  }
  for (let k = 0; k < 16; k++) {
    const a = ((k + 0.5) / 16) * TAU;
    tryAdd("lamp", Math.cos(a) * (RING_PATH.r1 + 1.0), Math.sin(a) * (RING_PATH.r1 + 1.0), DISC_Y, 0, 0.2, 0.2, 2.2);
  }
  for (let k = 0; k < 14; k++) {
    const a = ((k + 0.5) / 14) * TAU;
    tryAdd("lamp", Math.cos(a) * 47.0, Math.sin(a) * 47.0, DISC_Y, 0, 0.2, 0.2, 3.0);
  }
  for (const it of items) if (it.kind === "lamp") it.ry = facing(it.x, it.z, 0, 0);

  // --- Planting -------------------------------------------------------------------------
  const soil = DISC_Y + KERB_H - 0.12;
  const free = (x: number, z: number, rad: number) =>
    !items.some((it) => Math.hypot(it.x - x, it.z - z) < Math.max(it.hx, it.hz) + rad) && !trees.some((t) => Math.hypot(t.x - x, t.z - z) < rad + 0.5);
  const put = (kind: PlantKind, x: number, z: number, s: number, sy: number, petal = 0) =>
    plants.push({ kind, x, y: soil, z, s, sy, ry: r() * TAU, petal });

  for (const b of beds) {
    // Rows from edge to edge: flowers along both edges in colour drifts, a row of shrubs behind
    // the outer flowers, ornamental grasses down the middle. Each row is a list of points.
    const rows: { kind: PlantKind; pts: [number, number][]; s: [number, number]; sy: [number, number] }[] = [];
    const row = (kind: PlantKind, pts: [number, number][]) => {
      const s: [number, number] = kind === "shrub" ? [0.9, 1.2] : kind === "grass" ? [0.75, 1.0] : [0.85, 1.15];
      const sy: [number, number] = kind === "shrub" ? [0.7, 1.0] : [0.85, 1.2];
      rows.push({ kind, pts, s, sy });
    };
    if (b.shape === "sector") {
      const arc = (rr: number, step: number): [number, number][] => {
        const n = Math.max(1, Math.floor(((b.a1 - b.a0) * rr - 0.6) / step));
        return Array.from({ length: n }, (_, k) => {
          const a = b.a0 + ((k + 0.5) / n) * (b.a1 - b.a0);
          return [Math.cos(a) * rr, Math.sin(a) * rr];
        });
      };
      row("bloom", arc(b.r1 - 0.42, 0.55));
      row("shrub", arc(b.r1 - 1.35, 1.2));
      row("grass", arc((b.r0 + b.r1) / 2 - 0.35, 1.0));
      row("bloom", arc(b.r0 + 1.0, 0.55));
      row("bloom", arc(b.r0 + 0.45, 0.55));
    } else {
      // A planted border on a grid: shrubs along the outer side and the far end, then drifts of
      // grasses and flowers, flowers along the path and the near end.
      const sx = Math.sign(b.x0 + b.x1);
      const outer = sx > 0 ? b.x1 : b.x0;
      const shrubs: [number, number][] = [];
      const grasses: [number, number][] = [];
      const blooms: [number, number][] = [];
      const step = 0.62;
      for (let x = Math.min(b.x0, b.x1) + 0.42; x <= Math.max(b.x0, b.x1) - 0.4; x += step)
        for (let z = b.z0 + 0.42; z <= b.z1 - 0.4; z += step) {
          const back = Math.min(Math.abs(x - outer), b.z1 - z);
          const front = Math.min(Math.abs(x - (sx > 0 ? b.x0 : b.x1)), z - b.z0);
          const drift = Math.sin(x * 1.3 + z * 0.7) + Math.sin(z * 1.9 - x * 0.4);
          if (back < 1.0) {
            if ((Math.round(x / step) + Math.round(z / step)) % 2 === 0) shrubs.push([x, z]);
          } else if (front > 1.1 && drift > 0.5) {
            if ((Math.round(x / step) + Math.round(z / step)) % 2 === 0) grasses.push([x, z]);
          } else blooms.push([x, z]);
        }
      row("shrub", shrubs);
      row("grass", grasses);
      row("bloom", blooms);
    }
    let petal = Math.floor(r() * PETALS);
    let drift = 0;
    for (const rw of rows) {
      for (const [px, pz] of rw.pts) {
        const jx = px + (r() - 0.5) * 0.16;
        const jz = pz + (r() - 0.5) * 0.16;
        if (!inBed(b, jx, jz) || !free(jx, jz, rw.kind === "shrub" ? 0.55 : 0.32)) continue;
        if (rw.kind === "bloom" && ++drift > 3 + Math.floor(r() * 3)) {
          drift = 0;
          petal = (petal + 1 + Math.floor(r() * (PETALS - 1))) % PETALS;
        }
        const s = rw.s[0] + r() * (rw.s[1] - rw.s[0]);
        put(rw.kind, jx, jz, s, s * (rw.sy[0] + r() * (rw.sy[1] - rw.sy[0])), petal);
      }
    }
  }

  return { items, beds, plants, trees, clear, avenues, spawn };
}
