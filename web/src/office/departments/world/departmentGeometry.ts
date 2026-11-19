// A department's dressing on the tower it moved into, and the small sign on a tower that is free.
// Built from the towers' own Kit (`towerKit.ts`) and palette (`towerParts.ts`) so it reads as part
// of the same city, in the tower's local frame (y up from its forecourt, front along +z); the
// component places it with the lot's transform. The tower itself is never rebuilt.
//
// Budget (see the design): a dressing at most 3k triangles; all vacancy signs together at most 3k.

import { type BufferGeometry, Color } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { brand } from "../../../shared/brand";
import { TOWER_LOBBY_LIFT, type TowerEntrance } from "../../interior/building";
import { courtLayout, type Lot } from "../../world/city";
import { towerGrid } from "../../world/towerGrid";
import { Frame, Kit } from "../../world/towerKit";
import { COL } from "../../world/towerParts";
import { addFinish } from "../../world/towerSurface";
import type { Accent, Look } from "../types";

export const ACCENT: Record<Accent, Color> = {
  purple: new Color(brand.purple),
  lilac: new Color(brand.lilac),
  blue: new Color(brand.blue),
  lime: new Color(brand.lime),
  yellow: new Color(brand.yellow),
};

const WOOD = new Color("#c99a62");
const GRAPHITE = new Color("#2a2a30");
// Self-lit: values above 1 stay bright through tone mapping (as COL.lamp).
const WARM = new Color(1.5, 1.25, 0.9);

export type Built = { solid: BufferGeometry; lights: BufferGeometry | null; triangles: number };

const local = (): Kit => new Kit(new Frame({ x: 0, z: 0, ry: 0, baseY: 0 } as Lot));
/** Kit parts are indexed, hand-made ones are not: merge them all as non-indexed. */
const flat = (list: BufferGeometry[]) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g))) as BufferGeometry;

function finish(k: Kit): Built {
  const solid = addFinish(flat(k.solid));
  const lights = k.lights.length ? flat(k.lights) : null;
  solid.computeBoundingSphere();
  lights?.computeBoundingSphere();
  const tris = (g: BufferGeometry | null) => (g ? (g.index ? g.index.count : g.attributes.position.count) / 3 : 0);
  return { solid, lights, triangles: tris(solid) + tris(lights) };
}

// ---------------------------------------------------------------------------------------------
// Where things go on a tower (local frame).

/** The two banners: hung on the front facade either side of the entrance canopy. */
export const BANNER = { w: 2.6, h: 15, bottom: 6.2 } as const;

/** Where the banners hang: their centre x and the facade's z there, for the lot's footprint. */
export function bannerSpots(lot: Lot): { x: number; z: number }[] {
  const half = lot.d / 2;
  if (lot.style === "round") {
    const r = lot.w / 2;
    const x = r * 0.5;
    const z = Math.sqrt(r * r - x * x);
    return [-x, x].map((bx) => ({ x: bx, z: z + 0.45 }));
  }
  const chamferCut = lot.style === "chamfer" ? Math.min(lot.w, lot.d) * 0.22 : 0;
  const x = Math.max(7.6, lot.w / 2 - chamferCut - 2.2);
  return [-x, x].map((bx) => ({ x: bx, z: half + 0.35 }));
}

/** The department's sign: a totem at the front of the entrance plaza, beside the driveway. */
export function totemSpot(lot: Lot): { x: number; z: number } {
  const { z1, pw } = courtLayout(lot);
  return { x: Math.min(6.2, pw - 3.2), z: z1 - 1.4 };
}

/** The face of the totem's sign, relative to the totem's foot. */
export const TOTEM_FACE = { y: 2.35, w: 2.1, h: 2.9, z: 0.24 } as const;

/** The landmark of a look: on the lawn at the tower's front left corner. */
export function landmarkSpot(lot: Lot): { x: number; z: number } {
  const hw = lot.w / 2;
  return { x: -(hw + 6.5), z: lot.d / 2 - 0.5 };
}

// ---------------------------------------------------------------------------------------------
// The dressing.

/** Banner hardware: a steel arm and rail at the top, a weighted bar at the bottom. */
function bannerRigs(k: Kit, lot: Lot) {
  for (const s of bannerSpots(lot)) {
    const top = BANNER.bottom + BANNER.h;
    k.box(s.x, top + 0.05, s.z - 0.2, BANNER.w + 0.4, 0.14, 0.14, COL.steel);
    for (const dx of [-BANNER.w / 2, BANNER.w / 2]) k.box(s.x + dx, top - 0.05, s.z - 0.45, 0.1, 0.3, 0.5, COL.dark);
    k.box(s.x, BANNER.bottom - 0.12, s.z + 0.02, BANNER.w + 0.1, 0.12, 0.08, COL.dark);
  }
}

/** The totem: a granite foot, a dark frame round the sign, an accent cap that is lit. */
function totem(k: Kit, lot: Lot, accent: Color) {
  const t = totemSpot(lot);
  k.at(t.x, 0, t.z, 0, () => {
    k.rbox(0, 0, 0, 2.9, 0.3, 1.1, 0.05, COL.graniteDark);
    k.box(0, 0.3, 0, 2.5, 3.85, 0.42, COL.dark);
    k.box(0, 4.15, 0, 2.7, 0.22, 0.6, accent);
    k.box(0, 4.11, 0.31, 2.3, 0.05, 0.02, WARM, { light: true });
  });
}

/** The studio's landmark: a giant pencil standing on its end, leaning a little (about 10 m). */
function pencil(k: Kit, lot: Lot, accent: Color) {
  const s = landmarkSpot(lot);
  const u = 1.5; // scale of the whole pencil
  k.rbox(s.x, 0, s.z, 2.5, 0.45, 2.5, 0.1, COL.graniteDark);
  k.at(s.x, 0.45, s.z, 0.6, () => {
    const lean = 0.12;
    const up = (y: number) => [Math.sin(lean) * y * u, Math.cos(lean) * y * u] as const;
    const [o1, y1] = up(0.5);
    k.cyl(0, 0, 0, 0.42 * u, 0.42 * u, 0.5 * u, ACCENT.lilac, 8, { rx: lean }); // eraser
    k.cyl(0, y1, o1, 0.44 * u, 0.44 * u, 0.45 * u, COL.aluminium, 8, { rx: lean }); // ferrule
    const [o2, y2] = up(0.95);
    k.cyl(0, y2, o2, 0.42 * u, 0.42 * u, 4.6 * u, accent, 6, { rx: lean }); // body
    const [o3, y3] = up(5.55);
    k.cyl(0, y3, o3, 0.06 * u, 0.42 * u, 1.2 * u, WOOD, 6, { rx: lean }); // sharpened wood
    const [o4, y4] = up(6.45);
    k.cyl(0, y4, o4, 0.0, 0.15 * u, 0.32 * u, GRAPHITE, 6, { rx: lean }); // lead
  });
}

/** The workshop's landmark: a big cog on a plinth, in the accent. */
function cog(k: Kit, lot: Lot, accent: Color) {
  const s = landmarkSpot(lot);
  k.rbox(s.x, 0, s.z, 3.4, 0.4, 1.4, 0.06, COL.graniteDark);
  k.at(s.x, 2.2, s.z, 0, () => {
    k.cyl(0, 0, -0.25, 1.8, 1.8, 0.5, accent, 16, { rx: Math.PI / 2 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      k.box(Math.cos(a) * 1.95, Math.sin(a) * 1.95 - 0.25, 0, 0.55, 0.5, 0.5, accent, { rz: a });
    }
  });
}

/**
 * The way into a tower a department can be walked into (interior/building.ts `towerEntrance`):
 * granite steps inside the vestibule up to the lobby floor on the base course, and a stone reveal
 * round the see-through front window (a soffit at the lobby's ceiling and its two sides), so the
 * gap between the facade and the lobby's own glass is closed. Not a collider: indoors the floor and
 * the walls come from the lobby's layout.
 */
export function buildEntrance(lot: Lot, e: TowerEntrance): Built {
  const k = local();
  const { top, bottom, halfWidth, count } = e.steps;
  for (let i = 0; i < count; i++) {
    const front = bottom - ((bottom - top) * i) / (count - 1);
    k.box(0, 0, (e.facadeZ + front) / 2, halfWidth * 2, (TOWER_LOBBY_LIFT * (i + 1)) / count, front - e.facadeZ, COL.granite);
  }
  const gap = e.facadeZ - e.plateFront;
  if (gap > 0.02) {
    const lobbyH = towerGrid(lot).lobbyH;
    const z = (e.facadeZ + e.plateFront) / 2;
    k.box(0, lobbyH - 0.2, z, e.window * 2 + 0.2, 0.2, gap, COL.stone);
    for (const s of [-1, 1]) k.box(s * (e.window + 0.05), TOWER_LOBBY_LIFT - 0.02, z, 0.1, lobbyH - TOWER_LOBBY_LIFT - 0.18, gap, COL.stone);
  }
  return finish(k);
}

/** Everything a department adds to its tower except the sign faces (drawn from a canvas). */
export function buildDressing(look: Look, accent: Accent, lot: Lot): Built {
  const k = local();
  const color = ACCENT[accent];
  bannerRigs(k, lot);
  totem(k, lot, color);
  (look === "workshop" ? cog : pencil)(k, lot, color);
  return finish(k);
}

/**
 * The lit lobby: glow panels just outside the ground-floor glazing of the front, either side of
 * the entrance, drawn additively in the accent (`DepartmentTower.tsx`), so the lobby reads as lit
 * and busy without touching the tower's own meshes. Local frame, positions only.
 */
export function lobbyGlowPanels(lot: Lot): { x: number; z: number; ry: number; w: number }[] {
  if (lot.style === "round") {
    const r = lot.w / 2 + 0.06;
    return [-52, -30, 30, 52].map((deg) => {
      const a = (deg * Math.PI) / 180;
      return { x: Math.sin(a) * r, z: Math.cos(a) * r, ry: a, w: r * 0.36 };
    });
  }
  const half = lot.d / 2 + 0.06;
  const chamferCut = lot.style === "chamfer" ? Math.min(lot.w, lot.d) * 0.22 : 0;
  const inner = 3.7;
  const outer = lot.w / 2 - chamferCut - 0.9;
  const w = Math.max(1, outer - inner);
  return [-1, 1].map((side) => ({ x: side * (inner + w / 2), z: half, ry: 0, w }));
}

/** Height of the glowing lobby band. */
export const LOBBY_GLOW = { y: 0.8, h: 3.3 } as const;

/** The small sign at a free tower's entrance: a slim stand with a lit edge. */
export function buildVacancy(lot: Lot): Built {
  const k = local();
  const t = totemSpot(lot);
  k.at(t.x, 0, t.z, 0, () => {
    k.rbox(0, 0, 0, 1.6, 0.18, 0.7, 0.04, COL.graniteDark);
    k.box(0, 0.18, 0, 1.3, 1.85, 0.16, COL.dark);
    k.box(0, 2.03, 0, 1.4, 0.06, 0.24, WARM, { light: true });
  });
  return finish(k);
}

/** The face of the vacancy sign, relative to the stand's foot. */
export const VACANCY_FACE = { y: 1.1, w: 1.16, h: 1.5, z: 0.09 } as const;
