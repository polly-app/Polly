// Things that stand on and around a tower, each built from Kit primitives around its own origin
// (place them with kit.at). Rooftop plant: air handlers, chillers, cooling towers, lift overruns,
// masts, dishes, the window-cleaning crane, a helipad. Street level: entrance canopy, doors,
// loading dock, planters, lamps, bollards, benches, the building sign.

import { Color } from "three";
import type { Kit } from "./towerKit";

const c = (hex: string) => new Color(hex);

export const COL = {
  concrete: c("#9c9d9a"),
  roofDeck: c("#6a6d70"),
  terrace: c("#8f8c85"),
  dark: c("#2c3035"),
  steel: c("#8d9399"),
  aluminium: c("#a3a9b0"),
  unit: c("#c6c8c5"),
  unitDark: c("#4b4f54"),
  fan: c("#1b1d20"),
  cream: c("#d3cfc2"),
  duct: c("#b5babe"),
  white: c("#e4e6e6"),
  crane: c("#d3d5d4"),
  accent: c("#d6a11e"),
  granite: c("#8d8a83"),
  graniteDark: c("#3c3e41"),
  stone: c("#aaa69c"),
  hedge: c("#3e6a2b"),
  hedgeLight: c("#4c7a31"),
  soil: c("#3b3327"),
  wood: c("#8a6a45"),
  woodLight: c("#9c774b"),
  woodDark: c("#7a5c3b"),
  mulch: c("#4a3a2a"),
  pot: c("#4a4d50"),
  solar: c("#17233b"),
  tank: c("#7c8b95"),
  helipad: c("#515f58"),
  yellow: c("#e0b637"),
  doorGlass: c("#243039"),
  shutter: c("#6c7176"),
  // Self-lit (drawn unlit): values above 1 stay bright through tone mapping.
  lamp: new Color(1.7, 1.55, 1.3),
  beacon: new Color(2.6, 0.12, 0.08),
  padLight: new Color(0.3, 2.2, 0.6),
};

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Rooftop plant

/** Packaged air handler: w along x, d along z, intake louvre on the +z side, fans on top. */
export function airHandler(k: Kit, w: number, d: number) {
  k.box(0, 0, 0, w + 0.2, 0.22, d + 0.2, COL.dark);
  k.box(0, 0.22, 0, w, 1.9, d, COL.unit);
  k.box(0, 0.6, d / 2, w * 0.62, 1.1, 0.06, COL.unitDark);
  k.box(-w / 2, 0.5, 0, 0.05, 1.3, d * 0.5, COL.unitDark);
  const n = Math.max(1, Math.round(w / 1.6));
  const r = Math.min(w / n, d) * 0.36;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / n;
    k.cyl(x, 2.12, 0, r + 0.07, r + 0.07, 0.2, COL.unitDark, 14);
    k.cyl(x, 2.32, 0, r, r, 0.06, COL.fan, 14);
  }
  k.box(0, 0.55, -d / 2 - 0.45, 0.8, 0.7, 0.9, COL.duct);
}

/** Air-cooled chiller, `len` long along z: coil banks below, a row of fans on top. */
export function chiller(k: Kit, len: number) {
  k.box(0, 0, 0, 2.3, 0.2, len + 0.2, COL.dark);
  k.box(0, 0.2, 0, 2.1, 1.45, len, COL.unitDark);
  k.box(0, 1.65, 0, 2.3, 0.5, len, COL.unit);
  const n = Math.max(2, Math.round(len / 1.9));
  for (let i = 0; i < n; i++) {
    const z = -len / 2 + ((i + 0.5) * len) / n;
    k.cyl(0, 2.15, z, 0.8, 0.8, 0.14, COL.unit, 16);
    k.cyl(0, 2.29, z, 0.7, 0.7, 0.04, COL.fan, 16);
  }
  k.box(0, 0.2, len / 2 + 0.25, 1.1, 1.5, 0.5, COL.unit);
}

/** Round cooling tower: basin, louvred body, fan shroud on top, and its pipe riser. */
export function coolingTower(k: Kit, r: number) {
  k.cyl(0, 0, 0, r + 0.1, r + 0.1, 0.5, COL.unitDark, 20);
  k.cyl(0, 0.5, 0, r, r, 2.3, COL.cream, 20);
  k.cyl(0, 0.75, 0, r + 0.04, r + 0.04, 0.75, COL.unitDark, 20);
  k.cyl(0, 2.8, 0, r * 0.7, r, 0.7, COL.cream, 20);
  k.cyl(0, 3.5, 0, r * 0.72, r * 0.72, 0.35, COL.cream, 20);
  k.cyl(0, 3.85, 0, r * 0.64, r * 0.64, 0.04, COL.fan, 20);
  k.cyl(r + 0.28, 0, 0, 0.13, 0.13, 1.7, COL.tank, 8);
  k.box(r + 0.28, 1.6, 0, 0.5, 0.22, 0.22, COL.tank);
}

/** Lift overrun and stair head: a concrete box with a door and louvre on the +z side. */
export function liftCore(k: Kit, w: number, d: number, h: number) {
  k.box(0, 0, 0, w, h, d, COL.concrete);
  k.box(0, h, 0, w + 0.5, 0.2, d + 0.5, COL.dark);
  k.box(w * 0.22, 0, d / 2, 1.0, 2.1, 0.06, COL.dark);
  k.box(-w * 0.2, h * 0.5, d / 2, 1.3, 0.9, 0.06, COL.unitDark);
  // Split-unit condensers along the side.
  for (const z of [-d * 0.22, d * 0.22]) {
    k.box(w / 2 + 0.55, 0, z, 0.8, 0.95, 0.9, COL.unit);
    k.cyl(w / 2 + 0.55, 0.95, z, 0.3, 0.3, 0.05, COL.fan, 12);
  }
}

/** Round stair/lift drum (round towers, the HQ's spire base). */
export function drumCore(k: Kit, r: number, h: number) {
  k.cyl(0, 0, 0, r, r, h, COL.concrete, 28);
  k.cyl(0, h, 0, r + 0.3, r + 0.3, 0.22, COL.dark, 28);
  k.box(0, 0, r - 0.02, 1.0, 2.1, 0.08, COL.dark);
}

/** Telecom mast: stepped pole, two rings of panel antennas, a microwave drum, whip and beacons. */
export function mast(k: Kit, h: number) {
  k.box(0, 0, 0, 1.1, 0.3, 1.1, COL.dark);
  k.cyl(0, 0.3, 0, 0.16, 0.27, h * 0.55, COL.steel, 8);
  k.cyl(0, 0.3 + h * 0.55, 0, 0.09, 0.16, h * 0.3, COL.steel, 8);
  k.cyl(0, 0.3 + h * 0.85, 0, 0.025, 0.05, h * 0.15, COL.white, 6);
  for (const y of [h * 0.4, h * 0.6]) {
    k.cyl(0, y, 0, 0.6, 0.6, 0.07, COL.dark, 12);
    for (let j = 0; j < 3; j++) {
      const a = (j / 3) * TAU + y;
      k.box(Math.sin(a) * 0.62, y + 0.12, Math.cos(a) * 0.62, 0.3, 1.6, 0.13, COL.white, { ry: a });
    }
  }
  k.cyl(0.3, h * 0.5, 0, 0.42, 0.42, 0.24, COL.white, 14, { rz: -Math.PI / 2 });
  k.ball(0, h * 0.6 + 2, 0.2, 0.13, COL.beacon, { light: true });
  k.ball(0, 0.3 + h + 0.12, 0, 0.2, COL.beacon, { light: true });
}

/** Satellite dish on a post, looking up and along +z. */
export function dish(k: Kit, r: number) {
  k.box(0, 0, 0, 0.7, 0.12, 0.7, COL.dark);
  k.cyl(0, 0.12, 0, 0.08, 0.11, 1.2, COL.steel, 8);
  k.cyl(0, 1.3, 0, r, 0.14, r * 0.32, COL.white, 18, { rx: 0.95 });
  k.beam(0, 1.3, 0, 0.05, r * 0.95, 0, COL.steel, { rx: 0.95 - Math.PI / 2 });
}

/** Window-cleaning crane (BMU): carriage on rails, mast, a jib reaching along +z, hanging cradle. */
export function cleaningCrane(k: Kit, jib: number) {
  for (const z of [-0.9, 0.9]) k.box(0, 0, z, 6.5, 0.12, 0.14, COL.dark);
  k.box(0, 0.12, 0, 2.5, 1.1, 2.1, COL.crane);
  k.box(0, 1.22, 0, 2.5, 0.14, 2.1, COL.accent);
  k.cyl(0, 1.36, 0, 0.55, 0.68, 0.5, COL.unitDark, 14);
  k.box(0, 1.86, 0, 0.75, 2.3, 0.75, COL.crane);
  const pitch = 0.2;
  k.beam(0, 4.2, 0, 0.44, jib, 1.7, COL.crane, { rx: -pitch });
  k.box(0, 3.45, -1.75, 1.1, 0.8, 0.9, COL.unitDark);
  const reach = jib - 1.7;
  const tipZ = Math.cos(pitch) * reach;
  const tipY = 4.2 + Math.sin(pitch) * reach;
  k.box(0, tipY - 0.25, tipZ, 0.7, 0.4, 0.5, COL.accent);
  for (const x of [-1.0, 1.0]) k.cyl(x, tipY - 2.0, tipZ, 0.02, 0.02, 1.9, COL.dark, 4);
  k.box(0, tipY - 0.3, tipZ, 2.2, 0.06, 0.1, COL.dark);
  k.box(0, tipY - 2.9, tipZ, 2.4, 0.95, 0.75, COL.accent);
}

/** Helipad on legs above the roof: deck, safety net, landing circle and H, green edge lights. */
export function helipad(k: Kit, r: number) {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    k.cyl(Math.cos(a) * r * 0.74, 0, Math.sin(a) * r * 0.74, 0.14, 0.14, 1.5, COL.steel, 8);
  }
  k.cyl(0, 1.25, 0, r * 0.8, r * 0.8, 0.25, COL.unitDark, 28);
  k.cyl(0, 1.44, 0, r + 1.0, r + 1.0, 0.05, COL.steel, 32);
  k.cyl(0, 1.5, 0, r, r, 0.3, COL.helipad, 40);
  const y = 1.812;
  k.ring(0, y, 0, r * 0.8, r * 0.88, COL.yellow, 48);
  k.ring(0, y, 0, r * 0.94, r * 0.985, COL.white, 48);
  k.box(-0.19 * r, 1.8, 0, 0.1 * r, 0.014, 0.52 * r, COL.white);
  k.box(0.19 * r, 1.8, 0, 0.1 * r, 0.014, 0.52 * r, COL.white);
  k.box(0, 1.8, 0, 0.3 * r, 0.014, 0.1 * r, COL.white);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    k.ball(Math.cos(a) * r * 0.965, 1.84, Math.sin(a) * r * 0.965, 0.08, COL.padLight, { light: true });
  }
  // Access stair and windsock.
  for (let s = 0; s < 4; s++) k.box(0, 0, -r - 0.5 - s * 0.45, 1.2, 1.5 - s * 0.38, 0.45, COL.steel);
  k.cyl(r + 0.6, 1.5, -r * 0.4, 0.04, 0.04, 2.6, COL.white, 6);
  k.beam(r + 0.6, 4.0, -r * 0.4, 0.16, 0.9, 0, COL.accent, { ry: 0.6 });
}

/** A row of n tilted solar panels along x, facing +z. */
export function solarRow(k: Kit, n: number) {
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 1.2;
    k.box(x, 0.3, 0, 1.1, 0.05, 2.0, COL.solar, { rx: 0.4 });
    k.box(x, 0, 0.75, 0.06, 0.32, 0.06, COL.steel);
    k.box(x, 0, -0.75, 0.06, 0.95, 0.06, COL.steel);
  }
}

/** Vertical water tank on a stand. */
export function tank(k: Kit, r: number, h: number) {
  k.cyl(0, 0, 0, r * 0.9, r * 0.9, 0.3, COL.dark, 16);
  k.cyl(0, 0.3, 0, r, r, h, COL.tank, 18);
  k.cyl(0, 0.3 + h, 0, 0.2, r, 0.45, COL.tank, 18);
}

/** Mushroom exhaust vent. */
export function vent(k: Kit) {
  k.cyl(0, 0, 0, 0.24, 0.24, 0.6, COL.duct, 10);
  k.cyl(0, 0.6, 0, 0.12, 0.46, 0.22, COL.duct, 10);
}

/** Lightning rod. */
export function rod(k: Kit, h: number) {
  k.cyl(0, 0, 0, 0.02, 0.045, h, COL.steel, 5);
}

/** Duct running from (x0, z0) to (x1, z1) along one axis, raised on sleepers. */
export function duct(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number) {
  const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const len = along ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
  if (len < 0.5) return;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  k.box(cx, y + 0.35, cz, along ? len : 0.8, 0.6, along ? 0.8 : len, COL.duct);
  for (let s = 0.5; s < len; s += 2.2) {
    const t = s / len - 0.5;
    k.box(along ? cx + t * len : cx, y, along ? cz : cz + t * len, along ? 0.12 : 1.0, 0.35, along ? 1.0 : 0.12, COL.dark);
  }
}

/** The HQ's spire: a stepped needle with ring platforms and beacons, `h` tall. */
export function spire(k: Kit, h: number) {
  k.cyl(0, 0, 0, 1.5, 2.1, h * 0.12, COL.aluminium, 16);
  k.cyl(0, h * 0.12, 0, 1.05, 1.5, h * 0.3, COL.white, 16);
  k.cyl(0, h * 0.42, 0, 1.5, 1.5, 0.22, COL.dark, 16);
  k.cyl(0, h * 0.42 + 0.22, 0, 0.5, 1.0, h * 0.3, COL.white, 12);
  k.cyl(0, h * 0.72 + 0.22, 0, 0.85, 0.85, 0.18, COL.dark, 12);
  k.cyl(0, h * 0.72 + 0.4, 0, 0.08, 0.42, h * 0.28, COL.steel, 8);
  for (let j = 0; j < 4; j++) {
    const a = (j / 4) * TAU + 0.4;
    k.box(Math.sin(a) * 1.25, h * 0.2, Math.cos(a) * 1.25, 0.34, 2.0, 0.14, COL.white, { ry: a });
  }
  k.ball(0, h * 0.42 + 0.5, 1.5, 0.16, COL.beacon, { light: true });
  k.ball(0, h * 0.42 + 0.5, -1.5, 0.16, COL.beacon, { light: true });
  k.ball(0, h + 0.5, 0, 0.26, COL.beacon, { light: true });
}

// ---------------------------------------------------------------------------
// Roof gardens and street level

/** Raised stone planter, w along x and d along z, with a clipped hedge (instanced foliage). */
export function hedgePlanter(k: Kit, w: number, d: number, light = false) {
  k.rbox(0, 0, 0, w, 0.46, d, 0.05, COL.stone);
  k.rbox(0, 0.44, 0, w + 0.06, 0.07, d + 0.06, 0.025, COL.granite);
  k.box(0, 0.47, 0, w - 0.22, 0.03, d - 0.22, COL.soil);
  // The hedge in segments of about a metre along the long side, a little proud of the rim.
  const alongX = w >= d;
  const long = (alongX ? w : d) - 0.26;
  const short = (alongX ? d : w) - 0.26;
  const n = Math.max(1, Math.round(long / 1.1));
  const seg = long / n;
  const tint: [number, number, number] = light ? [1.07, 1.1, 1.0] : [0.93, 0.96, 0.92];
  for (let i = 0; i < n; i++) {
    const t = -long / 2 + (i + 0.5) * seg;
    k.plant("hedge", alongX ? t : 0, 0.47, alongX ? 0 : t, seg * 1.08, 0.72, short, alongX ? 0 : Math.PI / 2, tint);
  }
}

/** Square planter for a street tree (the tree itself is drawn by Trees.tsx), underplanted. */
export function treePlanter(k: Kit) {
  k.rbox(0, 0, 0, 2.3, 0.42, 2.3, 0.05, COL.stone);
  k.rbox(0, 0.4, 0, 2.36, 0.06, 2.36, 0.025, COL.granite);
  k.box(0, 0.42, 0, 1.98, 0.03, 1.98, COL.mulch);
  for (const [x, z] of [
    [-0.62, -0.62],
    [0.62, -0.62],
    [0.62, 0.62],
    [-0.62, 0.62],
  ])
    k.plant("shrub", x, 0.44, z, 0.55, 0.42, 0.55, x * 3 + z);
}

/** Street lamp; the arm reaches along +z. */
export function lamp(k: Kit) {
  k.cyl(0, 0, 0, 0.16, 0.19, 0.5, COL.dark, 8);
  k.cyl(0, 0.5, 0, 0.07, 0.11, 5.1, COL.dark, 8);
  k.beam(0, 5.55, 0, 0.09, 1.4, 0.1, COL.dark);
  k.box(0, 5.42, 1.15, 0.36, 0.13, 0.75, COL.dark);
  k.box(0, 5.39, 1.15, 0.26, 0.03, 0.6, COL.lamp, { light: true });
}

export function bollard(k: Kit) {
  k.cyl(0, 0, 0, 0.12, 0.13, 0.85, COL.steel, 10);
  k.cyl(0, 0.85, 0, 0.05, 0.12, 0.06, COL.steel, 10);
}

/** Bench facing +z: oak slats with rounded edges on two cast frames with armrests, 1.9 m long. */
export function bench(k: Kit) {
  const woods = [COL.wood, COL.woodLight, COL.woodDark];
  // Seat: five slats, their undersides at knee-probe height so the bench blocks the walker.
  for (let i = 0; i < 5; i++) k.rbox(0, 0.38, -0.2 + i * 0.1, 1.9, 0.04, 0.085, 0.014, woods[(i * 2) % 3], { grain: true });
  // Back: three slats leaning back.
  for (let i = 0; i < 3; i++) k.rbox(0, 0.5 + i * 0.13, -0.27 - i * 0.025, 1.9, 0.09, 0.035, 0.014, woods[(i + 1) % 3], { grain: true, rx: -0.2 });
  for (const x of [-0.82, 0.82]) {
    k.rbox(x, 0, 0.17, 0.06, 0.38, 0.06, 0.015, COL.dark);
    k.rbox(x, 0, -0.21, 0.06, 0.38, 0.06, 0.015, COL.dark);
    k.rbox(x, 0.33, -0.02, 0.05, 0.05, 0.48, 0.015, COL.dark);
    k.rbox(x, 0.38, -0.26, 0.05, 0.5, 0.05, 0.015, COL.dark, { rx: -0.2 });
    k.rbox(x, 0.42, 0.17, 0.045, 0.22, 0.045, 0.015, COL.dark);
    k.rbox(x, 0.63, -0.02, 0.075, 0.04, 0.5, 0.018, COL.dark);
    k.box(x, 0, 0.17, 0.1, 0.012, 0.1, COL.dark);
    k.box(x, 0, -0.21, 0.1, 0.012, 0.1, COL.dark);
  }
}

/** Building sign: a granite pylon with a lit name plate, facing ±z. */
export function signPylon(k: Kit) {
  k.box(0, 0, 0, 1.3, 0.15, 0.7, COL.stone);
  k.box(0, 0.15, 0, 1.0, 3.1, 0.4, COL.graniteDark);
  k.box(0, 1.9, 0, 0.74, 1.0, 0.46, COL.white);
  k.box(0, 0.7, 0, 0.74, 0.12, 0.44, COL.aluminium);
}

/** Entrance canopy fixed to a wall at z = 0, projecting along +z, on two columns. */
export function canopy(k: Kit, w: number, depth: number) {
  k.box(0, 4.5, depth / 2, w, 0.3, depth, COL.dark);
  k.box(0, 4.8, depth / 2, w + 0.3, 0.07, depth + 0.3, COL.aluminium);
  for (const x of [-w * 0.27, w * 0.27]) k.box(x, 4.47, depth / 2, 0.35, 0.03, depth - 1.2, COL.lamp, { light: true });
  for (const x of [-(w / 2 - 0.55), w / 2 - 0.55]) {
    k.cyl(x, 0, depth - 0.55, 0.15, 0.15, 4.5, COL.steel, 12);
    k.cyl(x, 0, depth - 0.55, 0.24, 0.24, 0.25, COL.graniteDark, 12);
  }
}

/** Secondary entrance on a wall at z = 0, facing +z: framed glass doors under a small canopy. */
export function sideDoor(k: Kit) {
  k.box(0, 0, 0.02, 2.7, 2.75, 0.18, COL.dark);
  k.box(0, 0.1, 0.1, 2.2, 2.4, 0.06, COL.doorGlass);
  k.box(0, 0.1, 0.14, 0.06, 2.4, 0.04, COL.aluminium);
  k.box(0, 3.0, 0.95, 3.8, 0.16, 1.9, COL.dark);
  k.box(0, 2.97, 0.95, 2.6, 0.03, 1.0, COL.lamp, { light: true });
}

/** Loading dock on a wall at z = 0, facing +z: roller shutter, dock bumpers, guard posts. */
export function loadingDock(k: Kit) {
  k.box(0, 0, 0.02, 5.4, 4.3, 0.16, COL.graniteDark);
  k.box(0, 0, 0.1, 4.5, 3.8, 0.08, COL.shutter);
  for (let y = 0.45; y < 3.7; y += 0.45) k.box(0, y, 0.15, 4.5, 0.035, 0.02, COL.unitDark);
  for (const x of [-3.0, 3.0]) {
    k.cyl(x, 0, 0.7, 0.13, 0.13, 1.0, COL.yellow, 10);
  }
  k.box(0, 4.35, 0.5, 5.8, 0.14, 1.0, COL.dark);
}
