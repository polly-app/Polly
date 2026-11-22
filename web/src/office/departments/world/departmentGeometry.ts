// A department's dressing on the tower it moved into, and the small sign on a tower that is free.
// Built from the towers' own Kit (`towerKit.ts`) and palette (`towerParts.ts`) so it reads as part
// of the same city, in the tower's local frame (y up from its forecourt, front along +z); the
// component places it with the lot's transform. The tower itself is never rebuilt.
//
// Budget (see the design): a dressing at most 3k triangles; all vacancy signs together at most 3k.

import { BufferGeometry, Color, Float32BufferAttribute } from "three";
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

// A pencil's own materials: cedar where it is sharpened, graphite, a pink eraser, a brass ferrule.
const CEDAR = new Color("#d8b083");
const GRAPHITE = new Color("#34363c");
const ERASER = new Color("#e59a94");
const BRASS = new Color("#b99a5b");
const BRASS_DARK = new Color("#8f7542");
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

// The studio's landmark: a giant pencil standing upright on its eraser on a stone plinth, made to
// a real pencil's proportions (about 18 times as long as it is wide). A six-sided painted body;
// a brass ferrule crimped in two bands of rings; a pink eraser; and a sharpened end where the cone
// cuts through the flats, so the paint ends in six scallops over a cedar cone and a graphite tip.

/** Sizes in metres. R is the body's radius to a corner of the hexagon. */
export const PENCIL = { R: 0.36, eraser: 0.42, ferrule: 0.72, body: 8.4, cone: 1.9, lead: 0.1, plinth: 0.85 } as const;

type Tri = { p: number[]; n: number[] };

/** Non-indexed geometry from triangles with their normals. */
function triangles(list: Tri[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(list.flatMap((t) => t.p), 3));
  g.setAttribute("normal", new Float32BufferAttribute(list.flatMap((t) => t.n), 3));
  return g;
}

/**
 * The painted body and the sharpened end, standing on y = 0 with its axis on y. The cone has its
 * base (radius R) at the top of the body and its apex at `cone` above; where it meets the flats the
 * paint ends higher at each flat's middle than at the corners, as on a real sharpened pencil.
 */
export function pencilParts(): { paint: BufferGeometry; wood: BufferGeometry; lead: BufferGeometry } {
  const { R, body: Y0, cone: L, lead: rg } = PENCIL;
  const apothem = R * Math.cos(Math.PI / 6);
  const STEPS = 6; // samples along each flat
  const paint: Tri[] = [];
  const wood: Tri[] = [];
  const lead: Tri[] = [];
  // Where the cone's radius has shrunk to r.
  const yAt = (r: number) => Y0 + L * (1 - r / R);
  const yLead = yAt(rg);
  const coneN = (x: number, z: number) => {
    const len = Math.hypot(x, z) || 1;
    const n = [x / len, R / L, z / len];
    const m = Math.hypot(n[0], n[1], n[2]);
    return n.map((v) => v / m);
  };
  for (let f = 0; f < 6; f++) {
    const a = (f / 6) * Math.PI * 2;
    const nx = Math.cos(a);
    const nz = Math.sin(a);
    // Points along the flat, from one corner to the next.
    const pts = Array.from({ length: STEPS + 1 }, (_, i) => {
      const s = (i / STEPS) * 2 - 1;
      const x = apothem * nx - s * (R / 2) * nz;
      const z = apothem * nz + s * (R / 2) * nx;
      return { x, z, y: yAt(Math.hypot(x, z)) };
    });
    const flatN = [nx, 0, nz];
    for (let i = 0; i < STEPS; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      // The flat, from the ferrule up to where the cone cuts it.
      paint.push({ p: [p0.x, 0, p0.z, p1.x, 0, p1.z, p1.x, p1.y, p1.z], n: [...flatN, ...flatN, ...flatN] });
      paint.push({ p: [p0.x, 0, p0.z, p1.x, p1.y, p1.z, p0.x, p0.y, p0.z], n: [...flatN, ...flatN, ...flatN] });
      // The cedar cone, from that edge to the graphite (straight lines towards the apex).
      const q0 = [(p0.x * rg) / Math.hypot(p0.x, p0.z), yLead, (p0.z * rg) / Math.hypot(p0.x, p0.z)];
      const q1 = [(p1.x * rg) / Math.hypot(p1.x, p1.z), yLead, (p1.z * rg) / Math.hypot(p1.x, p1.z)];
      const n0 = coneN(p0.x, p0.z);
      const n1 = coneN(p1.x, p1.z);
      wood.push({ p: [p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, q1[0], q1[1], q1[2]], n: [...n0, ...n1, ...n1] });
      wood.push({ p: [p0.x, p0.y, p0.z, q1[0], q1[1], q1[2], q0[0], q0[1], q0[2]], n: [...n0, ...n1, ...n0] });
      // The graphite: the rest of the cone, to a point worn a little round.
      const tip = Y0 + L * 0.985;
      const t = 0.012 / rg;
      lead.push({ p: [q0[0], q0[1], q0[2], q1[0], q1[1], q1[2], q1[0] * t, tip, q1[2] * t], n: [...n0, ...n1, ...n1] });
      lead.push({ p: [q0[0], q0[1], q0[2], q1[0] * t, tip, q1[2] * t, q0[0] * t, tip, q0[2] * t], n: [...n0, ...n1, ...n0] });
      lead.push({ p: [q0[0] * t, tip, q0[2] * t, q1[0] * t, tip, q1[2] * t, 0, tip + 0.004, 0], n: [0, 1, 0, 0, 1, 0, 0, 1, 0] });
    }
  }
  // Wound so the faces look outwards (three.js culls back faces).
  const out = (list: Tri[]) => list.map((t) => ({ p: [...t.p.slice(0, 3), ...t.p.slice(6, 9), ...t.p.slice(3, 6)], n: [...t.n.slice(0, 3), ...t.n.slice(6, 9), ...t.n.slice(3, 6)] }));
  return { paint: triangles(out(paint)), wood: triangles(out(wood)), lead: triangles(out(lead)) };
}

function pencil(k: Kit, lot: Lot, accent: Color) {
  const s = landmarkSpot(lot);
  const { R, eraser, ferrule, plinth } = PENCIL;
  // A two-step plinth: a dark granite slab, a lighter block, a plaque in the accent on its front.
  k.rbox(s.x, 0, s.z, 2.5, 0.28, 2.5, 0.06, COL.graniteDark);
  k.rbox(s.x, 0.28, s.z, 1.6, plinth - 0.28, 1.6, 0.05, COL.granite);
  k.box(s.x, 0.42, s.z + 0.8, 0.9, 0.26, 0.03, COL.dark);
  k.box(s.x, 0.44, s.z + 0.816, 0.7, 0.03, 0.01, accent);
  k.at(s.x, plinth, s.z, 0.35, () => {
    // The eraser, a little narrower than the ferrule, its top edge softened.
    k.cyl(0, 0, 0, R * 0.86, R * 0.86, eraser - 0.04, ERASER, 24);
    k.cyl(0, eraser - 0.04, 0, R * 0.82, R * 0.86, 0.04, ERASER, 24);
    // The ferrule: a brass sleeve round the body's corners, with two bands of crimped rings and a
    // plain middle.
    const f0 = eraser;
    k.cyl(0, f0, 0, R * 1.03, R * 1.03, ferrule, BRASS, 24);
    for (const band of [f0 + 0.08, f0 + ferrule - 0.26])
      for (let i = 0; i < 3; i++) k.cyl(0, band + i * 0.07, 0, R * 1.07, R * 1.07, 0.03, BRASS_DARK, 24, { open: true });
    // The painted body and its sharpened end, rising out of the ferrule.
    const parts = pencilParts();
    const base = f0 + ferrule - 0.06;
    k.shape(parts.paint, 0, base, 0, accent);
    k.shape(parts.wood, 0, base, 0, CEDAR);
    k.shape(parts.lead, 0, base, 0, GRAPHITE);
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
