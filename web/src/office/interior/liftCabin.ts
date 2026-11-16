// The lift cabin's finish, as merged geometry per material: warm oak veneer walls with a fluted
// walnut side, a brushed-steel feature strip with a floor display and backlit dot buttons on the
// back wall (and a smaller operating panel beside the doors), a stone floor in a bronze border, and
// an oak ceiling floating inside a lit cove. A bronze architrave frames the doorway on both faces,
// with the floor indicator over it inside and out (its faces carry liftCounter.ts's texture).
//
// The Core's plaster blocks (FloorShell) are the structure; everything here is a lining a few
// centimetres proud of them, so collision is unchanged. Built at y = 0 (the level's floor) in
// HQ-local x, z, once per plate and clear height. No React; three.js only.

import { BoxGeometry, type BufferGeometry, CylinderGeometry, PlaneGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { liftFrameFor } from "./liftFrame";
import type { Plate } from "./specialFloors";
import { boxUV } from "./surfaces";

/** Lining thickness and the kick strip under the panels. */
const T = 0.025;
const KICK = 0.1;
/** The architrave round the doorway. */
const ARCH = 0.07;
/** Fluted side wall: slat width, depth and pitch. */
const FLUTE = { w: 0.034, d: 0.03, pitch: 0.05 };
/** Gap between the oak ceiling panel and the walls: the lit cove. */
const COVE = 0.2;
/** The cabin ceiling sits this far under the floor's ceiling, and never above this. */
const CEILING_DROP = 0.08;
const CEILING_MAX = 2.95;

export type CabinParts = {
  oak: BufferGeometry;
  walnut: BufferGeometry;
  stone: BufferGeometry;
  metal: BufferGeometry;
  bronze: BufferGeometry;
  dark: BufferGeometry;
  /** The dot buttons (always shown). */
  lit: BufferGeometry;
  /** The floor indicator's faces, UV 0..1 each, for the counter texture (liftCounter.ts). */
  counter: BufferGeometry;
  /** Where the indicator faces are, for tests. */
  counterMounts: CounterMount[];
  /** The cabin ceiling and its cove (hidden in the Dollhouse). */
  ceilingOak: BufferGeometry;
  ceilingLit: BufferGeometry;
  /** Height of the cabin ceiling above the floor. */
  ceiling: number;
};

/**
 * One face of the floor indicator: centre x, y (above the floor), z, size and the way it faces. Each
 * is 2:1, like the counter canvas, and sits a millimetre proud of a dark bezel.
 */
export type CounterMount = { x: number; y: number; z: number; w: number; h: number; facing: 1 | -1 };

/** Outside, over the doors: big enough to read from across the lift lobby. */
const OUTER_COUNTER = { w: 0.48, h: 0.24, bezel: 0.03, gap: 0.03 };
/** Inside, over the doors: what a rider faces. */
const INNER_COUNTER = { w: 0.34, h: 0.17, bezel: 0.025, gap: 0.03 };
/** The hall station beside the doors outside: its steel plate, clear of the door frame. */
const HALL = { w: 0.2, y0: 1.0, y1: 1.5, gap: 0.22 };

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): BufferGeometry =>
  new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).toNonIndexed();

/** A round button facing +z (or -z), centred at x, y, its back on the plane z. */
const dot = (x: number, y: number, z: number, facing: 1 | -1): BufferGeometry =>
  new CylinderGeometry(0.009, 0.009, 0.006, 12)
    .rotateX(Math.PI / 2)
    .translate(x, y, z + facing * 0.003)
    .toNonIndexed();

/** Merges non-indexed pieces and gives them box-projected UVs in metres (wood and stone grain). */
function merged(list: BufferGeometry[]): BufferGeometry {
  const out = mergeGeometries(list)!;
  list.forEach((g) => g.dispose());
  boxUV(out);
  out.computeBoundingSphere();
  return out;
}

/** A column of backlit dots: `rows` pairs, top at y, on the plane z facing `facing`. */
function dots(cx: number, top: number, rows: number, z: number, facing: 1 | -1, out: BufferGeometry[]) {
  for (let r = 0; r < rows; r++) for (const dx of [-0.022, 0.022]) out.push(dot(cx + dx, top - r * 0.052, z, facing));
}

const cache = new Map<string, CabinParts>();

/**
 * The cabin finish of a plate's lift for a clear height (the level's floor to its ceiling), with
 * doors `doorTop` high and leaves `leafT` thick sliding in the middle of the front wall.
 */
export function cabinParts(plate: Plate, clear: number, doorTop: number, leafT: number): CabinParts {
  const key = `${plate.index}:${clear}:${doorTop}:${leafT}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const { cabin: c, cabinFrontZ, doorHalf } = liftFrameFor(plate);
  const top = Math.min(clear - CEILING_DROP, CEILING_MAX);
  const oak: BufferGeometry[] = [];
  const walnut: BufferGeometry[] = [];
  const stone: BufferGeometry[] = [];
  const metal: BufferGeometry[] = [];
  const bronze: BufferGeometry[] = [];
  const dark: BufferGeometry[] = [];
  const lit: BufferGeometry[] = [];
  const mounts: CounterMount[] = [];

  // Kick strip round the walls, under every panel.
  dark.push(box(c.x0, c.x1, 0, KICK, c.z0, c.z0 + T)); // back
  dark.push(box(c.x0, c.x0 + T, 0, KICK, c.z0, c.z1)); // left
  dark.push(box(c.x1 - T, c.x1, 0, KICK, c.z0, c.z1)); // right
  for (const s of [-1, 1]) {
    const a = s < 0 ? c.x0 : doorHalf + ARCH;
    const b = s < 0 ? -doorHalf - ARCH : c.x1;
    dark.push(box(a, b, 0, KICK, c.z1 - T, c.z1)); // front, either side of the doorway
  }

  // Back wall: two oak panels either side of a brushed-steel strip with the display and the dots.
  const strip = 0.15;
  oak.push(box(c.x0 + T, -strip - 0.012, KICK, top, c.z0, c.z0 + T));
  oak.push(box(strip + 0.012, c.x1 - T, KICK, top, c.z0, c.z0 + T));
  dark.push(box(-strip - 0.012, strip + 0.012, KICK, top, c.z0, c.z0 + T * 0.6)); // shadow reveals
  metal.push(box(-strip, strip, KICK, top, c.z0, c.z0 + T + 0.004));
  const backFace = c.z0 + T + 0.004;
  // The floor display: a dark bezel with the indicator face on it.
  dark.push(box(-0.09, 0.09, 1.62, 1.74, backFace, backFace + 0.004));
  mounts.push({ x: 0, y: 1.68, z: backFace + 0.005, w: 0.16, h: 0.08, facing: 1 });
  dots(0, 1.5, 10, backFace, 1, lit);

  // Left wall: fluted walnut over a dark backing.
  dark.push(box(c.x0, c.x0 + 0.01, KICK, top, c.z0 + T, c.z1 - T));
  for (let z = c.z0 + T + FLUTE.w / 2 + 0.01; z <= c.z1 - T - FLUTE.w / 2 - 0.01 + 1e-9; z += FLUTE.pitch) {
    walnut.push(box(c.x0 + 0.01, c.x0 + 0.01 + FLUTE.d, KICK, top, z - FLUTE.w / 2, z + FLUTE.w / 2));
  }

  // Right wall: three oak panels with dark reveals, and a bronze handrail on two standoffs.
  const span = c.z1 - T - (c.z0 + T);
  const gap = 0.014;
  const panel = (span - 2 * gap) / 3;
  dark.push(box(c.x1 - T * 0.6, c.x1, KICK, top, c.z0 + T, c.z1 - T));
  for (let i = 0; i < 3; i++) {
    const z0 = c.z0 + T + i * (panel + gap);
    oak.push(box(c.x1 - T, c.x1, KICK, top, z0, z0 + panel));
  }
  const railX = c.x1 - T - 0.06;
  bronze.push(box(railX - 0.016, railX + 0.016, 0.9, 0.94, c.z0 + 0.35, c.z1 - 0.35));
  for (const z of [c.z0 + 0.5, c.z1 - 0.5]) bronze.push(box(railX + 0.016, c.x1 - T, 0.905, 0.935, z - 0.015, z + 0.015));

  // Front wall, inside: oak either side of the doorway and over it, a bronze architrave round the
  // opening, and a small operating panel on the right.
  for (const s of [-1, 1]) {
    const a = s < 0 ? c.x0 + T : doorHalf + ARCH;
    const b = s < 0 ? -doorHalf - ARCH : c.x1 - T;
    oak.push(box(a, b, KICK, top, c.z1 - T, c.z1));
  }
  oak.push(box(-doorHalf, doorHalf, doorTop + ARCH, top, c.z1 - T, c.z1));
  // The architrave lines the doorway through the wall, on both sides of the leaves (which slide
  // into the jambs between the two linings), so no plaster edge shows round the doors.
  const leafZ = (c.z1 + cabinFrontZ) / 2;
  const inner: [number, number] = [c.z1 - T - 0.01, leafZ - leafT / 2 - 0.004];
  const outer: [number, number] = [leafZ + leafT / 2 + 0.004, cabinFrontZ + 0.03];
  // Bronze shows only as a 2 cm frame on each face; the depth of the jamb is dark, since polished
  // metal seen edge-on mirrors the bright room and reads as a pale stripe.
  const FACE = 0.02;
  // The linings stand 4 mm proud of the plaster jambs and head, so the two never share a plane.
  const PROUD = 0.004;
  const lining = (z0: number, z1: number, into: BufferGeometry[]) => {
    for (const s of [-1, 1]) into.push(box(s < 0 ? -doorHalf - ARCH : doorHalf - PROUD, s < 0 ? -doorHalf + PROUD : doorHalf + ARCH, 0, doorTop + ARCH, z0, z1));
    into.push(box(-doorHalf - ARCH, doorHalf + ARCH, doorTop - PROUD, doorTop + ARCH, z0, z1));
  };
  lining(inner[0], inner[0] + FACE, bronze);
  lining(inner[0] + FACE, inner[1], dark);
  lining(outer[0], outer[1] - FACE, dark);
  lining(outer[1] - FACE, outer[1], bronze);
  // The pocket the leaves slide into: the Core is solid, so a thin dark skin 1 to 3 mm in front of
  // the plaster jamb stands for it. Closed leaves cover it; open ones (Lift.tsx slides them a
  // little past the jamb) are hidden behind it.
  for (const s of [-1, 1]) {
    const a = s * (doorHalf - 0.001);
    const b = s * (doorHalf - 0.003);
    dark.push(box(Math.min(a, b), Math.max(a, b), 0, doorTop, inner[1], outer[0]));
  }
  // The soffit over the leaves, under the header (its edge hides in the leaf tops).
  dark.push(box(-doorHalf, doorHalf, doorTop - 0.004, doorTop + 0.01, inner[1], outer[0]));
  const copX = (doorHalf + ARCH + c.x1 - T) / 2;
  const copFace = c.z1 - T - 0.004;
  metal.push(box(copX - 0.07, copX + 0.07, 0.95, 1.65, copFace, c.z1 - T));
  dark.push(box(copX - 0.05, copX + 0.05, 1.52, 1.6, copFace - 0.004, copFace));
  mounts.push({ x: copX, y: 1.56, z: copFace - 0.005, w: 0.09, h: 0.045, facing: -1 });
  dots(copX, 1.44, 8, copFace, -1, lit);

  // The indicator over the doors, on both faces of the front wall, each on a dark bezel standing
  // clear of the architrave. Outside it sits on the Core cladding's dark lining over the doors
  // (shellFinish.ts, 15 mm proud of the wall).
  const over = (spec: typeof OUTER_COUNTER, face: number, facing: 1 | -1) => {
    const y0 = doorTop + ARCH + spec.gap;
    const y = y0 + spec.bezel + spec.h / 2;
    const hw = spec.w / 2 + spec.bezel;
    const back = face + facing * 0.02;
    dark.push(box(-hw, hw, y0, y0 + spec.h + 2 * spec.bezel, Math.min(face, back), Math.max(face, back)));
    mounts.push({ x: 0, y, z: back + facing * 0.001, w: spec.w, h: spec.h, facing });
  };
  over(OUTER_COUNTER, cabinFrontZ + 0.015, 1);
  over(INNER_COUNTER, c.z1 - T, -1);

  // The hall station right of the doors, outside: a steel plate with the indicator at eye level
  // (the follow camera looks down past the one over the doors) and two lit call buttons.
  const hallX = doorHalf + 0.08 + HALL.gap + HALL.w / 2;
  const hallFace = cabinFrontZ + 0.015;
  metal.push(box(hallX - HALL.w / 2, hallX + HALL.w / 2, HALL.y0, HALL.y1, hallFace, hallFace + 0.012));
  const hallPlate = hallFace + 0.012;
  dark.push(box(hallX - 0.085, hallX + 0.085, 1.4 - 0.05, 1.4 + 0.05, hallPlate, hallPlate + 0.004));
  mounts.push({ x: hallX, y: 1.4, z: hallPlate + 0.005, w: 0.15, h: 0.075, facing: 1 });
  for (const y of [1.2, 1.12]) lit.push(new CylinderGeometry(0.018, 0.018, 0.008, 20).rotateX(Math.PI / 2).translate(hallX, y, hallPlate + 0.004).toNonIndexed());


  // Floor: stone inside a bronze border, and a steel sill across the doorway.
  bronze.push(box(c.x0, c.x1, 0, 0.01, c.z0, c.z1));
  stone.push(box(c.x0 + 0.06, c.x1 - 0.06, 0.01, 0.016, c.z0 + 0.06, c.z1 - 0.06));
  metal.push(box(-doorHalf, doorHalf, 0, 0.012, c.z1 - 0.02, cabinFrontZ));

  // Ceiling: an oak panel with the lit cove round it, the cove a little higher.
  const ceilingOak = merged([box(c.x0 + COVE, c.x1 - COVE, top, top + 0.04, c.z0 + COVE, c.z1 - COVE)]);
  const ceilingLit = merged([box(c.x0, c.x1, top + 0.05, top + 0.06, c.z0, c.z1)]);

  const faces = mounts.map((m) => {
    const g = new PlaneGeometry(m.w, m.h);
    if (m.facing < 0) g.rotateY(Math.PI);
    return g.translate(m.x, m.y, m.z).toNonIndexed();
  });
  const counter = mergeGeometries(faces)!;
  faces.forEach((g) => g.dispose());
  counter.computeBoundingSphere();

  const out: CabinParts = {
    oak: merged(oak),
    walnut: merged(walnut),
    stone: merged(stone),
    metal: merged(metal),
    bronze: merged(bronze),
    dark: merged(dark),
    lit: merged(lit),
    counter,
    counterMounts: mounts,
    ceilingOak,
    ceilingLit,
    ceiling: top,
  };
  cache.set(key, out);
  return out;
}

/** A door leaf with UVs in metres (oak grain at its true scale), centred on the origin. */
const leaves = new Map<string, BufferGeometry>();
export function leafGeometry(w: number, h: number, t: number): BufferGeometry {
  const key = `${w}:${h}:${t}`;
  let g = leaves.get(key);
  if (!g) {
    g = boxUV(new BoxGeometry(w, h, t).toNonIndexed());
    g.computeBoundingSphere();
    leaves.set(key, g);
  }
  return g;
}
