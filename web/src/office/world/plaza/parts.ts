// Street furniture for the HQ plaza, each built around its own origin from Kit primitives, like
// towerParts.ts. Three kits take the pieces: `k` the solid parts (merged into the HQ's solid mesh,
// so they collide and cost no draw call), `g` the self-lit parts (the plaza's glow mesh, tinted by
// the theme), `w` the water (the fountain's mesh). Plants go to `k.plant`.

import { Color } from "three";
import { brand } from "../../../shared/brand";
import { cap, type Frame, type Kit, type Mesher, type Pt, type Values } from "../towerKit";
import { COL } from "../towerParts";
import { type Bed, KERB_H } from "./layout";

const TAU = Math.PI * 2;

export const PLAZA_COL = {
  // Self-lit: values above 1 stay bright through tone mapping.
  lamp: new Color(1.75, 1.6, 1.32),
  brand: new Color(brand.purple).multiplyScalar(2.2),
  sign: new Color(1.25, 1.25, 1.3),
  water: new Color("#4f8ea6"),
  waterDeep: new Color("#2d5f73"),
  spray: new Color("#9fc6d6"),
  flagWhite: new Color(brand.white).multiplyScalar(0.9),
  flagPurple: new Color(brand.purple),
  flagBlue: new Color(brand.blue),
};

/** Runs `build` with every kit placed at (x, y, z), turned by ry (each kit keeps its own stack). */
export function atAll(kits: Kit[], x: number, y: number, z: number, ry: number, build: () => void) {
  const [first, ...rest] = kits;
  if (!first) return build();
  first.at(x, y, z, ry, () => atAll(rest, x, y, z, ry, build));
}

/** Bloom colours, from the brand palette, softened toward white the way petals are. */
const PETAL_COLORS = [
  new Color(brand.pink).lerp(new Color(brand.white), 0.25),
  new Color(brand.yellow),
  new Color(brand.white).multiplyScalar(0.95),
  new Color(brand.purple).lerp(new Color(brand.white), 0.45),
  new Color(brand.blue).lerp(new Color(brand.white), 0.2),
];

/** Petal tint of bloom colour `i` (see Plant.petal), as an instance colour. */
export const petalTint = (i: number): [number, number, number] => PETAL_COLORS[((i % PETAL_COLORS.length) + PETAL_COLORS.length) % PETAL_COLORS.length].toArray() as [number, number, number];

/** Post-top plaza lamp: slim pole, lantern with a lit diffuser, 4.2 m. */
export function plazaLamp(k: Kit, g: Kit) {
  k.cyl(0, 0, 0, 0.13, 0.17, 0.42, COL.dark, 12);
  k.cyl(0, 0.42, 0, 0.055, 0.075, 3.4, COL.dark, 10);
  k.cyl(0, 3.82, 0, 0.12, 0.07, 0.1, COL.dark, 12);
  g.cyl(0, 3.92, 0, 0.24, 0.2, 0.3, PLAZA_COL.lamp, 16, { light: true });
  k.cyl(0, 4.22, 0, 0.3, 0.3, 0.035, COL.dark, 18);
  k.cyl(0, 4.255, 0, 0.06, 0.3, 0.08, COL.dark, 18);
}

/** Low path light: a steel post with a lit band under its cap. */
export function bollardLight(k: Kit, g: Kit) {
  k.cyl(0, 0, 0, 0.1, 0.11, 0.62, COL.dark, 12);
  g.cyl(0, 0.62, 0, 0.088, 0.088, 0.13, PLAZA_COL.lamp, 12, { light: true });
  k.cyl(0, 0.75, 0, 0.115, 0.115, 0.06, COL.dark, 12);
}

/** Ground uplight under a feature tree. */
export function uplight(k: Kit, g: Kit) {
  k.cyl(0, 0, 0, 0.16, 0.16, 0.03, COL.steel, 12);
  g.cyl(0, 0.03, 0, 0.11, 0.11, 0.01, PLAZA_COL.lamp, 12, { light: true });
}

/** Litter bin: steel drum with a darker lid and a slot. */
export function bin(k: Kit) {
  k.cyl(0, 0, 0, 0.25, 0.23, 0.05, COL.dark, 14);
  k.cyl(0, 0.05, 0, 0.25, 0.25, 0.78, COL.steel, 14);
  k.cyl(0, 0.83, 0, 0.27, 0.27, 0.06, COL.dark, 14);
  k.cyl(0, 0.89, 0, 0.12, 0.25, 0.08, COL.dark, 14);
  k.box(0, 0.62, 0.235, 0.22, 0.08, 0.03, COL.fan);
}

/** Row of `n` bike hoops along x (bikes stand along z). */
export function bikeRack(k: Kit, n: number) {
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 0.95;
    for (const z of [-0.33, 0.33]) k.cyl(x, 0, z, 0.03, 0.03, 0.72, COL.steel, 8);
    k.cyl(x, 0.75, -0.33, 0.03, 0.03, 0.66, COL.steel, 8, { rx: Math.PI / 2 });
    for (const z of [-0.33, 0.33]) k.ball(x, 0.72, z * 0.94, 0.045, COL.steel);
  }
  k.box(0, 0, 0, (n - 1) * 0.95 + 0.3, 0.02, 0.12, COL.steel);
}

/** Flag pole, 6.6 m (under the lobby's Dollhouse cut), with a flag waving out along +x. */
export function flagPole(k: Kit, color: Color, side: number) {
  k.cyl(0, 0, 0, 0.18, 0.2, 0.18, COL.graniteDark, 14);
  k.cyl(0, 0.18, 0, 0.035, 0.06, 6.4, COL.aluminium, 10);
  k.ball(0, 6.62, 0, 0.07, COL.aluminium);
  // The flag in four panels along +x (or -x), each turned a little against the last: a wave.
  let x = 0.04;
  let z = 0;
  for (let i = 0; i < 4; i++) {
    const a = (i % 2 === 0 ? 1 : -1) * 0.22;
    const dx = 0.48 * Math.cos(a);
    const dz = 0.48 * Math.sin(a);
    k.box(side * (x + dx / 2), 5.15, z + dz / 2, 0.5, 1.15, 0.02, color, { ry: -side * a });
    x += dx;
    z += dz;
  }
}

/** Large planter pot by the door with a clipped ball of box on top. */
export function pot(k: Kit, size: number) {
  k.cyl(0, 0, 0, 0.42 * size, 0.33 * size, 0.08, COL.dark, 20);
  k.cyl(0, 0.08, 0, 0.47 * size, 0.36 * size, 0.78 * size, COL.pot, 24);
  k.cyl(0, 0.08 + 0.78 * size, 0, 0.5 * size, 0.5 * size, 0.06, COL.pot, 24);
  k.cyl(0, 0.1 + 0.78 * size, 0, 0.43 * size, 0.43 * size, 0.05, COL.mulch, 20);
  k.plant("shrub", 0, 0.12 + 0.78 * size, 0, 0.95 * size, 0.95 * size, 0.95 * size, size * 2);
}

/** Wayfinding totem facing +z: a dark slab with a lit directory panel. */
export function wayfinding(k: Kit, g: Kit) {
  k.rbox(0, 0, 0, 0.64, 0.1, 0.24, 0.02, COL.granite);
  k.rbox(0, 0.1, 0, 0.56, 2.1, 0.16, 0.02, COL.graniteDark);
  g.box(0, 0.75, 0.081, 0.42, 1.1, 0.01, PLAZA_COL.sign, { light: true });
  g.box(0, 1.98, 0.081, 0.42, 0.1, 0.01, PLAZA_COL.brand, { light: true });
  g.box(0, 0.75, -0.081, 0.42, 1.1, 0.01, PLAZA_COL.sign, { light: true });
}

/** Low granite monument at the avenue mouth, facing +z, with a lit band in the brand colour. */
export function monument(k: Kit, g: Kit) {
  k.rbox(0, 0, 0, 3.0, 0.12, 0.72, 0.03, COL.granite);
  k.rbox(0, 0.12, 0, 2.8, 0.95, 0.5, 0.03, COL.graniteDark);
  g.box(0, 0.5, 0.251, 2.2, 0.18, 0.01, PLAZA_COL.brand, { light: true });
  g.box(0, 0.5, -0.251, 2.2, 0.18, 0.01, PLAZA_COL.brand, { light: true });
  k.rbox(0, 1.07, 0, 2.86, 0.05, 0.56, 0.02, COL.stone);
}

/** Raised round planter with a tree (Trees.tsx) and box balls around it. */
export function roundPlanter(k: Kit) {
  k.cyl(0, 0, 0, 1.5, 1.52, 0.5, COL.stone, 32);
  k.cyl(0, 0.5, 0, 1.56, 1.56, 0.06, COL.granite, 32);
  k.cyl(0, 0.52, 0, 1.36, 1.36, 0.05, COL.mulch, 28);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    k.plant("shrub", Math.cos(a) * 0.95, 0.55, Math.sin(a) * 0.95, 0.62, 0.5, 0.62, a);
  }
}

/** Low square planter of flowers between a pair of benches. */
export function flowerPlanter(k: Kit, petal: (i: number) => [number, number, number]) {
  k.rbox(0, 0, 0, 1.64, 0.48, 1.64, 0.05, COL.stone);
  k.rbox(0, 0.46, 0, 1.7, 0.06, 1.7, 0.025, COL.granite);
  k.box(0, 0.49, 0, 1.38, 0.02, 1.38, COL.mulch);
  k.plant("shrub", 0, 0.5, 0, 0.75, 0.6, 0.75, 0.4);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.39;
    k.plant("bloom", Math.cos(a) * 0.5, 0.5, Math.sin(a) * 0.5, 0.82, 0.9, 0.82, a * 2, petal(i));
  }
}

/** Scale of the fountain model (4.3 m across, 2.9 m tall as modelled) on the plaza: 7.3 m across. */
export const FOUNTAIN_SCALE = [1.7, 1.15, 1.7] as const;

/**
 * Octagonal fountain: the stone is a model (public/models/plaza/fountain.glb, drawn by
 * PlazaModels.tsx), the water is built here to fit it: the pool in the basin, water in both bowls,
 * streams spilling from the bowl rims, the centre jet and a ring of low jets. Heights and radii
 * are the model's, measured in Blender, times FOUNTAIN_SCALE. Its corners lie on the axes, like a
 * three.js cylinder with eight segments.
 */
export function fountain(k: Kit, w: Kit, cx: number, cy: number, cz: number) {
  const [sx, sy] = FOUNTAIN_SCALE;
  const y = (v: number) => v * sy;
  const r = (v: number) => v * sx;
  atAll([k, w], cx, cy, cz, 0, () => {
    k.model("fountain", 0, 0, 0, 0, ...FOUNTAIN_SCALE);
    // Pool, and the water in the two bowls.
    w.cyl(0, y(0.42), 0, r(1.85), r(1.8), y(0.2), PLAZA_COL.waterDeep, 8);
    w.cyl(0, y(1.74), 0, r(0.86), r(0.7), y(0.12), PLAZA_COL.water, 8);
    w.cyl(0, y(2.72), 0, r(0.5), r(0.4), y(0.08), PLAZA_COL.water, 8);
    // Streams spilling from the middle of each rim edge of both bowls (the corners lie on the
    // axes, so the edge middles are at odd multiples of 22.5°).
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TAU;
      const [ca, sa] = [Math.cos(a), Math.sin(a)];
      w.cyl(ca * r(0.97 * 0.93), y(0.62), sa * r(0.97 * 0.93), 0.05, 0.075, y(1.88 - 0.62), PLAZA_COL.spray, 6);
      w.cyl(ca * r(0.56 * 0.93), y(1.86), sa * r(0.56 * 0.93), 0.035, 0.05, y(2.83 - 1.86), PLAZA_COL.spray, 6);
    }
    // The centre jet with its crown, and low jets around the pool.
    w.cyl(0, y(2.83), 0, 0.025, 0.07, 1.0, PLAZA_COL.spray, 10);
    w.ball(0, y(2.83) + 1.0, 0, 0.12, PLAZA_COL.spray);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      w.cyl(Math.cos(a) * r(1.45), y(0.62), Math.sin(a) * r(1.45), 0.018, 0.045, 0.65, PLAZA_COL.spray, 6);
    }
  });
}

/** Raised bed: stone kerb (seat height, so it blocks the walker) around a mulch top. */
export function bedKerb(k: Kit, solid: Mesher, f: Frame, bed: Bed, y: number) {
  const T = 0.3;
  const top = y + KERB_H;
  const mulch: Values = { color: COL.mulch.toArray() };
  const seg = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ry = Math.atan2(z0 - z1, x1 - x0);
    k.at((x0 + x1) / 2, y, (z0 + z1) / 2, ry, () => {
      k.rbox(0, 0, 0, len + T * 0.98, KERB_H - 0.06, T, 0.03, COL.stone);
      k.rbox(0, KERB_H - 0.07, 0, len + T * 1.02, 0.07, T + 0.06, 0.025, COL.granite);
    });
  };
  if (bed.shape === "rect") {
    const { x0, x1, z0, z1 } = bed;
    seg(x0, z0, x1, z0);
    seg(x1, z0, x1, z1);
    seg(x1, z1, x0, z1);
    seg(x0, z1, x0, z0);
    cap(solid, f, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], top - 0.1, () => mulch);
    return;
  }
  const { r0, r1, a0, a1 } = bed;
  const at = (rr: number, a: number): [number, number] => [Math.cos(a) * rr, Math.sin(a) * rr];
  for (const rr of [r0, r1]) {
    const n = Math.max(2, Math.ceil(((a1 - a0) * rr) / 1.3));
    for (let i = 0; i < n; i++) {
      const [ax, az] = at(rr, a0 + ((a1 - a0) * i) / n);
      const [bx, bz] = at(rr, a0 + ((a1 - a0) * (i + 1)) / n);
      seg(ax, az, bx, bz);
    }
  }
  for (const a of [a0, a1]) {
    const [ax, az] = at(r0, a);
    const [bx, bz] = at(r1, a);
    seg(ax, az, bx, bz);
  }
  const n = Math.max(2, Math.ceil(((a1 - a0) * r1) / 1.3));
  const outline: Pt[] = [];
  for (let i = 0; i <= n; i++) outline.push(at(r1, a0 + ((a1 - a0) * i) / n));
  for (let i = n; i >= 0; i--) outline.push(at(r0, a0 + ((a1 - a0) * i) / n));
  cap(solid, f, outline, top - 0.1, () => mulch);
}
