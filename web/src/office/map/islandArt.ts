// The shapes of the island drawing, worked out from the world's own data: the coast and the sand
// line from the terrain's height, the woods from the forest noise, the roads and the towers'
// footprints from the city layout. Computed once, the first time the map opens, and kept: the
// island never changes. All coordinates are in the drawing's 0..ART_SIZE square (see
// `projectWorld` in mapModel.ts for the transform).

import { PLATES } from "../interior/specialFloors";
import { LOTS, lotPoint, nearLot } from "../world/city";
import { forestAmount, groundHeight, nearestRoad, PLAZA_RADIUS, ROAD_WIDTH, ROADS } from "../world/island";
import { mulberry32 } from "../world/noise";
import { ISLAND_HALF } from "./mapModel";

export const ART_SIZE = 1000;
/** Drawing units per metre. */
export const ART_SCALE = ART_SIZE / (2 * ISLAND_HALF);

export type ArtRoad = { d: string; width: number; main: boolean };
export type ArtLot = {
  points: string;
  /** The roof's inner edge (the parapet), a little inside the footprint. */
  roof: string;
  cx: number;
  cy: number;
  r: number | null;
  /** Radius of a circle round the footprint, drawing units (for hit areas and labels). */
  reach: number;
};

export type IslandArt = {
  /** Closed paths, outside in: the shelf (deeper water), the pale shallows, the reef (just off the beach), the sand, the grass. */
  shelf: string;
  shallows: string;
  reef: string;
  sand: string;
  grass: string;
  /** Clumps of trees: centre and radius. */
  woods: { x: number; y: number; r: number }[];
  roads: ArtRoad[];
  plaza: { x: number; y: number; r: number };
  /** The other towers' footprints (a circle when `r` is set). */
  lots: ArtLot[];
  /** The HQ: its footprint, its centre, and the middle of its front doors. */
  hq: { points: string; roof: string; x: number; y: number; reach: number; door: { x: number; y: number } };
};

const n = (v: number) => Math.round(v * 10) / 10;
const ax = (x: number) => (x + ISLAND_HALF) * ART_SCALE;

/** The distance from the centre, along angle `a`, where the ground drops below `height`. */
function shore(a: number, height: number): number {
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  // From beyond the ring road outward: inland the ground is graded for roads and towers.
  let r = 180;
  const limit = ISLAND_HALF * 1.2;
  while (r < limit && groundHeight(cos * r, sin * r) >= height) r += 6;
  let lo = r - 6;
  let hi = r;
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;
    if (groundHeight(cos * mid, sin * mid) >= height) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** A smooth closed path through points (quadratic curves through the midpoints). */
function closedPath(points: readonly [number, number][]): string {
  const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const count = points.length;
  const start = mid(points[count - 1], points[0]);
  let d = `M${n(start[0])} ${n(start[1])}`;
  for (let i = 0; i < count; i++) {
    const p = points[i];
    const m = mid(p, points[(i + 1) % count]);
    d += `Q${n(p[0])} ${n(p[1])} ${n(m[0])} ${n(m[1])}`;
  }
  return `${d}Z`;
}

/** The contour where the ground is at `height`, as a closed path. `grow` pushes it out, in metres. */
function contour(height: number, grow = 0): string {
  const STEPS = 120;
  const points: [number, number][] = [];
  for (let i = 0; i < STEPS; i++) {
    const a = (i / STEPS) * Math.PI * 2;
    const r = shore(a, height) + grow;
    points.push([ax(Math.cos(a) * r), ax(Math.sin(a) * r)]);
  }
  return closedPath(points);
}

const polygon = (points: readonly [number, number][]): string => points.map(([x, z]) => `${n(ax(x))},${n(ax(z))}`).join(" ");

/** The same polygon pulled toward (cx, cz) by `scale`, world metres in. */
const inset = (points: readonly [number, number][], cx: number, cz: number, scale: number): [number, number][] =>
  points.map(([x, z]) => [cx + (x - cx) * scale, cz + (z - cz) * scale]);

/** The largest distance from (cx, cz) to a corner, in drawing units. */
const reachOf = (points: readonly [number, number][], cx: number, cz: number): number => n(Math.max(...points.map(([x, z]) => Math.hypot(x - cx, z - cz))) * ART_SCALE);

function build(): IslandArt {
  // Woods: where the forest noise is high, on grass, clear of roads, towers and the plaza.
  const rng = mulberry32(90210);
  const woods: IslandArt["woods"] = [];
  const STEP = 21;
  for (let gx = -280; gx <= 280; gx += STEP) {
    for (let gz = -280; gz <= 280; gz += STEP) {
      const x = gx + (rng() - 0.5) * STEP * 0.7;
      const z = gz + (rng() - 0.5) * STEP * 0.7;
      const size = 0.7 + rng() * 0.6;
      if (forestAmount(x, z) < 0.16 || groundHeight(x, z) < 2.7) continue;
      if (Math.hypot(x, z) < PLAZA_RADIUS + 14 || nearLot(x, z, 8) || nearestRoad(x, z).d < ROAD_WIDTH / 2 + 9) continue;
      woods.push({ x: n(ax(x)), y: n(ax(z)), r: n(8.5 * size * ART_SCALE) });
    }
  }

  const roads: ArtRoad[] = ROADS.map((road) => {
    // Every second point is plenty at this scale.
    const pts = road.points.filter((_, i) => i % 2 === 0 || i === road.points.length - 1);
    const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${n(ax(p.x))} ${n(ax(p.z))}`).join("") + (road.closed ? "Z" : "");
    return { d, width: n((road.width ?? ROAD_WIDTH) * ART_SCALE), main: road.width === undefined };
  });

  const lots: ArtLot[] = LOTS.slice(1).map((lot) => {
    const hw = lot.w / 2;
    const hd = lot.d / 2;
    const corners = ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as const).map(([x, z]) => lotPoint(lot, x, z));
    const round = lot.style === "round";
    return {
      points: polygon(corners),
      roof: polygon(inset(corners, lot.x, lot.z, 0.7)),
      cx: n(ax(lot.x)),
      cy: n(ax(lot.z)),
      r: round ? n(hw * ART_SCALE) : null,
      reach: round ? n(hw * ART_SCALE) : reachOf(corners, lot.x, lot.z),
    };
  });

  // The HQ's lowest plate: a square with its corners cut.
  const hqLot = LOTS[0];
  const { half, chamfer } = PLATES[0];
  const c = half - chamfer;
  const octagon = ([[-c, -half], [c, -half], [half, -c], [half, c], [c, half], [-c, half], [-half, c], [-half, -c]] as const).map(([x, z]) => lotPoint(hqLot, x, z));
  const [doorX, doorZ] = lotPoint(hqLot, 0, half);

  return {
    shelf: contour(-7, 6),
    shallows: contour(-3.5, 4),
    reef: contour(-1.2, 2),
    sand: contour(0.3),
    grass: contour(2.4),
    woods,
    roads,
    plaza: { x: n(ax(0)), y: n(ax(0)), r: n(PLAZA_RADIUS * ART_SCALE) },
    lots,
    hq: {
      points: polygon(octagon),
      roof: polygon(inset(octagon, hqLot.x, hqLot.z, 0.62)),
      x: n(ax(hqLot.x)),
      y: n(ax(hqLot.z)),
      reach: reachOf(octagon, hqLot.x, hqLot.z),
      door: { x: n(ax(doorX)), y: n(ax(doorZ)) },
    },
  };
}

let art: IslandArt | null = null;

/** The island's shapes. Built on the first call (a few milliseconds), then the same object. */
export function islandArt(): IslandArt {
  art ??= build();
  return art;
}
