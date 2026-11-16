// The furniture kit: every furniture type built from parts, grouped by the surface each part is
// made of (oak, walnut, lacquer, metal, fabric, ... see surfaces.ts), one merged geometry per
// surface with UVs in metres, cached per theme for the whole session (never disposed), plus the
// pure `buildInstanceGroups` that turns a layout into one instance list per type. Larger parts
// get rounded edges, so the pieces catch the light like real furniture.
//
// Every geometry is centred on its footprint with y = 0 on the floor, and faces its local +z (a
// sofa's seat, a screen, a focus pod's opening; a desk's modesty panel and a chair's open side). Sizes come from `FURNITURE_SIZE` and triangle limits from `FURNITURE_TRIANGLES`.

import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, type Color } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { turn } from "./footprint";
import { FURNITURE_SIZE, POD, yawOfPlacement } from "./furniture";
import { paletteFor, type Palette } from "./palette";
import { triangleCount } from "./shellGeometry";
import { boxUV, type Surface, surfaceOfRole, TINTED } from "./surfaces";
import type { Theme } from "./themes";
import type { FloorLayout, FurnitureType } from "./types";

export { triangleCount };

/** Every furniture type, in a fixed order. */
export const FURNITURE_TYPES: readonly FurnitureType[] = [
  "desk",
  "chair",
  "monitor",
  "meetingTable",
  "sofa",
  "kitchenCounter",
  "plant",
  "receptionDesk",
  "executiveDesk",
  "wallScreen",
  "coffeeTable",
  "diningTable",
  "gameTable",
  "rug",
  "rugAlt",
  "armchair",
  "planter",
  "tallPlant",
  "shelf",
  "booth",
  "fridge",
  "whiteboard",
  "stool",
  "kiosk",
  "executiveChair",
  "leatherSofa",
  "loungeChair",
  "guestChair",
  "credenza",
  "bookcase",
  "sideTable",
  "rugLarge",
];

/** A monitor stands on a desk: its geometry starts at this height (the desk top). */
export const MONITOR_BASE_Y = 0.75;
/** The reception desk's working top behind its counter, at desk height (a monitor stands on it). */
export const RECEPTION_TOP_Y = MONITOR_BASE_Y;

type Span = readonly [number, number];

/** Gives every vertex of a geometry one colour. */
function paint(g: BufferGeometry, c: Color): BufferGeometry {
  const n = g.getAttribute("position").count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.userData.color = c;
  return g;
}

/**
 * A box given by its three extents (x, y, z ranges). Boxes at least 3 cm in every direction get
 * rounded edges (a radius of up to 1.5 cm); thinner ones stay sharp (12 triangles).
 */
function cube(c: Color, [x0, x1]: Span, [y0, y1]: Span, [z0, z1]: Span): BufferGeometry {
  const w = x1 - x0;
  const h = y1 - y0;
  const d = z1 - z0;
  const min = Math.min(w, h, d);
  const g = min >= 0.03 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(0.015, min * 0.3)) : new BoxGeometry(w, h, d);
  return paint(g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), c);
}

/** Four square legs at the corners of a w x d top, `inset` from the edge, `leg` wide, up to `top`. */
function legs(c: Color, w: number, d: number, top: number, leg: number, inset: number): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (w / 2 - inset - leg / 2);
      const cz = sz * (d / 2 - inset - leg / 2);
      out.push(cube(c, [cx - leg / 2, cx + leg / 2], [0, top], [cz - leg / 2, cz + leg / 2]));
    }
  }
  return out;
}

/** A castor under a leg at (x, z): a small dark wheel, 7 cm tall. */
const castor = (c: Color, x: number, z: number): BufferGeometry =>
  paint(new CylinderGeometry(0.035, 0.035, 0.03, 8, 1).rotateX(Math.PI / 2).translate(x, 0.035, z), c);

type Builder = (p: Palette, w: number, d: number, h: number) => BufferGeometry[];

const BUILDERS: Record<FurnitureType, Builder> = {
  desk: (p, w, d, h) => [
    cube(p.deskTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    ...legs(p.deskLeg, w, d, h - 0.04, 0.05, 0.04),
    cube(p.deskLeg, [-w / 2 + 0.1, w / 2 - 0.1], [0.25, h - 0.05], [d / 2 - 0.1, d / 2 - 0.08]),
  ],
  // An office chair: a padded seat and back on a gas lift over a star base.
  chair: (p, w, d, h) => [
    cube(p.chair, [-w / 2 + 0.02, w / 2 - 0.02], [0.42, 0.5], [-d / 2 + 0.06, d / 2 - 0.02]),
    cube(p.chair, [-w / 2 + 0.04, w / 2 - 0.04], [0.56, h], [-d / 2, -d / 2 + 0.07]),
    cube(p.deskLeg, [-0.03, 0.03], [0.5, 0.6], [-d / 2 + 0.03, -d / 2 + 0.07]),
    paint(new CylinderGeometry(0.025, 0.025, 0.36, 6, 1).translate(0, 0.24, 0), p.deskLeg),
    cube(p.deskLeg, [-w / 2 + 0.02, w / 2 - 0.02], [0.04, 0.07], [-0.03, 0.03]),
    cube(p.deskLeg, [-0.03, 0.03], [0.04, 0.07], [-d / 2 + 0.02, d / 2 - 0.02]),
  ],
  monitor: (p, w, d) => [
    cube(p.monitor, [-0.12, 0.12], [MONITOR_BASE_Y, MONITOR_BASE_Y + 0.02], [-d / 2 + 0.02, 0.06]),
    cube(p.monitor, [-0.025, 0.025], [MONITOR_BASE_Y + 0.02, MONITOR_BASE_Y + 0.18], [-0.04, 0.0]),
    cube(p.monitor, [-w / 2, w / 2], [MONITOR_BASE_Y + 0.15, MONITOR_BASE_Y + 0.45], [-0.04, 0.0]),
    cube(p.screen, [-w / 2 + 0.02, w / 2 - 0.02], [MONITOR_BASE_Y + 0.17, MONITOR_BASE_Y + 0.43], [0.0, 0.01]),
  ],
  meetingTable: (p, w, d, h) => [
    cube(p.tableTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    ...legs(p.deskLeg, w, d, h - 0.04, 0.08, 0.12),
  ],
  sofa: (p, w, d, h) => [
    cube(p.sofa, [-w / 2, w / 2], [0.05, 0.3], [-d / 2, d / 2]),
    cube(p.sofa, [-w / 2, w / 2], [0.3, h], [-d / 2, -d / 2 + 0.2]),
    cube(p.sofa, [-w / 2, -w / 2 + 0.15], [0.3, 0.6], [-d / 2 + 0.2, d / 2]),
    cube(p.sofa, [w / 2 - 0.15, w / 2], [0.3, 0.6], [-d / 2 + 0.2, d / 2]),
    cube(p.sofa, [-w / 2 + 0.15, w / 2 - 0.15], [0.3, 0.4], [-d / 2 + 0.2, d / 2]),
  ],
  // White lacquer cabinets on a dark plinth under a marble top, with brass pulls.
  kitchenCounter: (p, w, d, h) => [
    cube(p.metal, [-w / 2 + 0.03, w / 2 - 0.03], [0, 0.1], [-d / 2 + 0.03, d / 2 - 0.06]),
    cube(p.counter, [-w / 2, w / 2], [0.1, h - 0.04], [-d / 2, d / 2 - 0.03]),
    cube(p.floorStone, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    ...[-w / 4, w / 4].map((x) => cube(p.liftTrim, [x - 0.15, x + 0.15], [h - 0.14, h - 0.12], [d / 2 - 0.03, d / 2 - 0.01])),
  ],
  plant: (p) => [
    paint(new CylinderGeometry(0.21, 0.16, 0.42, 8, 1).translate(0, 0.21, 0), p.pot),
    paint(new IcosahedronGeometry(0.26, 0).scale(1, 1.3, 1).translate(0, 0.74, 0), p.leaf),
    paint(new IcosahedronGeometry(0.19, 0).scale(1, 1.2, 1).translate(0.09, 0.98, -0.05), p.leaf),
    paint(new IcosahedronGeometry(0.16, 0).translate(-0.12, 0.62, 0.1), p.leaf),
  ],
  // Walnut body on a recessed plinth: a raised front with a marble counter overhanging it and a
  // brass strip, and behind it, at desk height, the receptionist's working top (deep enough for
  // the monitor the lobby stands on it) with a keyboard, a mouse and a desk phone.
  receptionDesk: (p, w, d, h) => {
    const top = RECEPTION_TOP_Y;
    return [
      cube(p.metal, [-w / 2 + 0.06, w / 2 - 0.06], [0, 0.08], [-d / 2 + 0.06, d / 2 - 0.1]),
      cube(p.reception, [-w / 2, w / 2], [0.08, h - 0.05], [-0.02, d / 2 - 0.05]),
      cube(p.reception, [-w / 2, w / 2], [0.08, top - 0.04], [-d / 2 + 0.03, 0]),
      cube(p.floorStone, [-w / 2, w / 2], [h - 0.05, h], [-0.05, d / 2]),
      cube(p.liftTrim, [-w / 2 + 0.04, w / 2 - 0.04], [0.16, 0.19], [d / 2 - 0.06, d / 2 - 0.045]),
      cube(p.floorStone, [-w / 2 + 0.02, w / 2 - 0.02], [top - 0.04, top], [-d / 2, -0.02]),
      // Keyboard and mouse, in front of the monitor (at z -0.17, see lobby.ts). The receptionist
      // faces +z, so her right hand is on -x.
      cube(p.metal, [-0.22, 0.22], [top, top + 0.014], [-0.43, -0.29]),
      cube(p.floorStone, [-0.205, 0.205], [top + 0.014, top + 0.02], [-0.42, -0.30]),
      cube(p.metal, [-0.35, -0.29], [top, top + 0.022], [-0.42, -0.33]),
      // A desk phone to her left.
      cube(p.monitor, [0.58, 0.78], [top, top + 0.028], [-0.42, -0.24]),
      cube(p.metal, [0.6, 0.76], [top + 0.028, top + 0.05], [-0.27, -0.235]),
    ];
  },
  executiveDesk: (p, w, d, h) => [
    cube(p.deskTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    cube(p.deskLeg, [-w / 2 + 0.05, -0.45], [0, h - 0.04], [-d / 2 + 0.05, d / 2 - 0.05]),
    cube(p.deskLeg, [0.45, w / 2 - 0.05], [0, h - 0.04], [-d / 2 + 0.05, d / 2 - 0.05]),
    cube(p.deskLeg, [-0.45, 0.45], [0.2, h - 0.04], [d / 2 - 0.07, d / 2 - 0.04]),
    cube(p.cabinet, [-w / 2 + 0.1, -0.5], [0.45, 0.65], [d / 2 - 0.05, d / 2 - 0.03]),
    cube(p.cabinet, [0.5, w / 2 - 0.1], [0.45, 0.65], [d / 2 - 0.05, d / 2 - 0.03]),
  ],
  wallScreen: (p, w, d, h) => [
    cube(p.cabinet, [-w / 2 + 0.1, w / 2 - 0.1], [0, 0.9], [-d / 2 + 0.01, d / 2 - 0.01]),
    cube(p.monitor, [-w / 2, w / 2], [0.9, h], [-d / 2, d / 2]),
  ],
  coffeeTable: (p, w, d, h) => [
    cube(p.tableTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    ...legs(p.deskLeg, w, d, h - 0.04, 0.05, 0.06),
  ],
  diningTable: (p, w, d, h) => [
    cube(p.tableTop, [-w / 2, w / 2], [h - 0.04, h], [-d / 2, d / 2]),
    cube(p.deskLeg, [-0.06, 0.06], [0.03, h - 0.04], [-0.06, 0.06]),
    cube(p.deskLeg, [-0.4, 0.4], [0, 0.03], [-0.3, 0.3]),
  ],
  // A table-tennis table: a blue top in two halves with white lines, a net on two clamp posts
  // across the middle, and a black steel undercarriage on castors under each half. `h` is the top
  // of the net; the playing surface is at the regulation 76 cm.
  gameTable: (p, w, d, h) => {
    const top = 0.76;
    const th = 0.025;
    const line = 0.02;
    const mark = (x0: number, x1: number, z0: number, z1: number) => cube(p.frost, [x0, x1], [top, top + 0.001], [z0, z1]);
    const out = [
      cube(p.gameTop, [-w / 2, -0.004], [top - th, top], [-d / 2, d / 2]),
      cube(p.gameTop, [0.004, w / 2], [top - th, top], [-d / 2, d / 2]),
      // The lines: both sides, both ends, and the centre line for doubles.
      mark(-w / 2, w / 2, -d / 2, -d / 2 + line),
      mark(-w / 2, w / 2, d / 2 - line, d / 2),
      mark(-w / 2, -w / 2 + line, -d / 2 + line, d / 2 - line),
      mark(w / 2 - line, w / 2, -d / 2 + line, d / 2 - line),
      mark(-w / 2 + line, w / 2 - line, -0.0015, 0.0015),
      // The net: a dark mesh with a white tape along its top, clamped to a post at each side.
      cube(p.panelDark, [-0.002, 0.002], [top, h - 0.0125], [-d / 2 + 0.03, d / 2 - 0.03]),
      cube(p.frost, [-0.003, 0.003], [h - 0.0125, h], [-d / 2 + 0.03, d / 2 - 0.03]),
      ...[-1, 1].map((s) => cube(p.metal, [-0.015, 0.015], [top - th - 0.02, h], s < 0 ? [-d / 2, -d / 2 + 0.03] : [d / 2 - 0.03, d / 2])),
    ];
    // Under each half: two leg frames (a pair of legs and a stretcher) and a rail between them.
    const leg = 0.04;
    const lz = d / 2 - 0.18;
    for (const s of [-1, 1]) {
      for (const x of [s * 0.32, s * (w / 2 - 0.22)]) {
        for (const z of [-lz, lz]) {
          out.push(cube(p.metal, [x - leg / 2, x + leg / 2], [0.07, top - th], [z - leg / 2, z + leg / 2]));
          out.push(castor(p.monitor, x, z));
        }
        out.push(cube(p.metal, [x - leg / 2, x + leg / 2], [0.28, 0.32], [-lz, lz]));
      }
      out.push(cube(p.metal, [Math.min(s * 0.32, s * (w / 2 - 0.22)), Math.max(s * 0.32, s * (w / 2 - 0.22))], [0.28, 0.32], [-0.02, 0.02]));
      // The apron under the edge of the top.
      out.push(cube(p.metal, s < 0 ? [-w / 2 + 0.05, -0.05] : [0.05, w / 2 - 0.05], [top - th - 0.05, top - th], [-d / 2 + 0.05, d / 2 - 0.05]));
    }
    return out;
  },
  rug: (p, w, d, h) => [cube(p.rug, [-w / 2, w / 2], [0, h], [-d / 2, d / 2])],
  rugAlt: (p, w, d, h) => [cube(p.rugAlt, [-w / 2, w / 2], [0, h], [-d / 2, d / 2])],
  // A large wool rug with a border in the darker tone.
  rugLarge: (p, w, d, h) => [
    cube(p.rugAlt, [-w / 2, w / 2], [0, h - 0.002], [-d / 2, d / 2]),
    cube(p.rug, [-w / 2 + 0.18, w / 2 - 0.18], [0, h], [-d / 2 + 0.18, d / 2 - 0.18]),
  ],
  armchair: (p, w, d, h) => [
    cube(p.sofaAlt, [-w / 2, w / 2], [0.1, 0.42], [-d / 2, d / 2]),
    cube(p.sofaAlt, [-w / 2, w / 2], [0.42, h], [-d / 2, -d / 2 + 0.18]),
    cube(p.sofaAlt, [-w / 2, -w / 2 + 0.14], [0.42, 0.62], [-d / 2 + 0.18, d / 2]),
    cube(p.sofaAlt, [w / 2 - 0.14, w / 2], [0.42, 0.62], [-d / 2 + 0.18, d / 2]),
    ...legs(p.wood, w, d, 0.1, 0.05, 0.05),
  ],
  // An oak trough with dark soil; the plants in it are the calathea model (see modelKit.ts).
  planter: (p, w, d) => [
    cube(p.wood, [-w / 2, w / 2], [0, 0.45], [-d / 2, d / 2]),
    cube(p.pot, [-w / 2 + 0.04, w / 2 - 0.04], [0.45, 0.47], [-d / 2 + 0.04, d / 2 - 0.04]),
  ],
  tallPlant: (p, _w, _d, h) => [
    paint(new CylinderGeometry(0.3, 0.24, 0.5, 8, 1).translate(0, 0.25, 0), p.pot),
    paint(new CylinderGeometry(0.03, 0.035, 0.9, 5, 1).translate(0, 0.9, 0), p.wood),
    paint(new IcosahedronGeometry(0.36, 0).scale(1, 1.2, 1).translate(0, 1.45, 0), p.leaf),
    paint(new IcosahedronGeometry(0.26, 0).translate(0.18, 1.72, 0.08), p.leaf),
    paint(new IcosahedronGeometry(0.24, 0).translate(-0.17, 1.2, -0.06), p.leaf),
    paint(new IcosahedronGeometry(0.2, 0).translate(0.05, h - 0.2, -0.1), p.leaf),
  ],
  shelf: (p, w, d, h) => {
    const t = 0.03;
    const out = [
      cube(p.wood, [-w / 2, -w / 2 + t], [0, h], [-d / 2, d / 2]),
      cube(p.wood, [w / 2 - t, w / 2], [0, h], [-d / 2, d / 2]),
      cube(p.wood, [-w / 2, w / 2], [0, h], [-d / 2, -d / 2 + 0.02]),
    ];
    const rows = 5;
    for (let r = 0; r <= rows; r++) {
      const y = (r * (h - t)) / rows;
      out.push(cube(p.wood, [-w / 2 + t, w / 2 - t], [y, y + t], [-d / 2, d / 2]));
      if (r === rows) continue;
      // A run of books on each shelf, leaving a gap at one end that moves from shelf to shelf.
      const gap = 0.25 + ((r * 0.37) % 0.5);
      const x0 = r % 2 === 0 ? -w / 2 + t + 0.02 : -w / 2 + t + gap;
      const x1 = r % 2 === 0 ? w / 2 - t - gap : w / 2 - t - 0.02;
      const bookH = 0.22 + (r % 3) * 0.03;
      out.push(cube(r % 2 ? p.book : r % 3 ? p.rugAlt : p.felt, [x0, x1], [y + t, y + t + bookH], [-d / 2 + 0.06, d / 2 - 0.05]));
    }
    return out;
  },
  // A focus pod: an upholstered shell (back, sides and roof) in quilted panels with dark seams,
  // open at the front inside an oak frame, lined in a pale fabric, with a cushioned bench and a back
  // cushion, an oak ledge on one wall for a laptop and a lamp (decorLayout.ts), and a light panel in
  // the roof. Nothing in it is glass, so it reads as a seat, not a cubicle.
  booth: (p, w, d, h) => {
    const t = 0.08;
    const base = 0.06;
    const roof = 0.12;
    const trim = 0.025;
    const seam = 0.008;
    const lining = 0.012;
    const top = h - roof;
    const xi = w / 2 - t;
    const zb = -d / 2 + t;
    const zf = d / 2 - trim;
    /** `n` panels side by side over [a, b], a seam between each. */
    const panels = (a: number, b: number, n: number): Span[] =>
      Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n + (i ? seam / 2 : 0), a + ((b - a) * (i + 1)) / n - (i < n - 1 ? seam / 2 : 0)] as const);
    const out = [
      // A recessed plinth, its top the pod's carpeted floor (matte, so it does not shine).
      cube(p.rugAlt, [-w / 2 + 0.03, w / 2 - 0.03], [0, base], [-d / 2 + 0.03, d / 2 - 0.03]),
      // The dark cores the seams show.
      cube(p.panelDark, [-w / 2 + 0.012, -xi], [base, top], [zb, zf]),
      cube(p.panelDark, [xi, w / 2 - 0.012], [base, top], [zb, zf]),
      cube(p.panelDark, [-w / 2, w / 2], [base, top], [-d / 2 + 0.012, zb]),
      // Quilted panels: three down each side, three across the back, the roof in one.
      ...panels(zb, zf, 3).flatMap((z) => [cube(p.booth, [-w / 2, -xi], [base, top], z), cube(p.booth, [xi, w / 2], [base, top], z)]),
      ...panels(-w / 2, w / 2, 3).map((x) => cube(p.booth, x, [base, top], [-d / 2, zb])),
      cube(p.booth, [-w / 2, w / 2], [top, h], [-d / 2, zf]),
      // The oak frame round the opening.
      cube(p.wood, [-w / 2, -xi], [base, h], [zf, d / 2]),
      cube(p.wood, [xi, w / 2], [base, h], [zf, d / 2]),
      cube(p.wood, [-xi, xi], [top, h], [zf, d / 2]),
      // The pale lining inside.
      cube(p.sofaAlt, [-xi, xi], [base, top], [zb, zb + lining]),
      cube(p.sofaAlt, [-xi, -xi + lining], [base, top], [zb + lining, zf]),
      cube(p.sofaAlt, [xi - lining, xi], [base, top], [zb + lining, zf]),
      // The bench, its seat and back cushions.
      cube(p.booth, [-xi + lining, xi - lining], [base, 0.38], [zb + lining, zb + 0.5]),
      cube(p.sofa, [-xi + lining + 0.01, xi - lining - 0.01], [0.38, POD.seat.y], [zb + lining, zb + 0.53]),
      cube(p.sofa, [-xi + lining + 0.02, xi - lining - 0.02], [0.5, 1.02], [zb + lining, zb + lining + 0.1]),
      // The ledge on the +x wall, beside the knees, and the light panel in the roof.
      cube(p.wood, [POD.ledge.x0, POD.ledge.x1], [POD.ledge.y - 0.03, POD.ledge.y], [POD.ledge.z0, POD.ledge.z1]),
      cube(p.lamp, [-0.28, 0.28], [top - 0.012, top], [-0.22, 0.22]),
    ];
    return out;
  },
  fridge: (p, w, d, h) => [
    cube(p.counter, [-w / 2, w / 2], [0, h], [-d / 2, d / 2 - 0.02]),
    cube(p.doorLeaf, [-w / 2 + 0.02, w / 2 - 0.02], [0.02, h - 0.02], [d / 2 - 0.02, d / 2]),
    cube(p.metal, [w / 2 - 0.1, w / 2 - 0.07], [0.9, 1.5], [d / 2 - 0.02, d / 2]),
  ],
  whiteboard: (p, w, d, h) => [
    cube(p.counter, [-w / 2 + 0.05, w / 2 - 0.05], [0.8, h - 0.05], [-0.02, 0.02]),
    cube(p.metal, [-w / 2, w / 2], [h - 0.05, h], [-0.03, 0.03]),
    cube(p.metal, [-w / 2, w / 2], [0.75, 0.8], [-0.03, 0.06]),
    cube(p.metal, [-w / 2, -w / 2 + 0.05], [0, h], [-0.03, 0.03]),
    cube(p.metal, [w / 2 - 0.05, w / 2], [0, h], [-0.03, 0.03]),
    cube(p.metal, [-w / 2, -w / 2 + 0.05], [0, 0.04], [-d / 2, d / 2]),
    cube(p.metal, [w / 2 - 0.05, w / 2], [0, 0.04], [-d / 2, d / 2]),
    // A few strokes of marker.
    cube(p.sofa, [-w / 2 + 0.2, -0.1], [1.45, 1.48], [0.02, 0.025]),
    cube(p.screen, [-w / 2 + 0.2, 0.3], [1.3, 1.33], [0.02, 0.025]),
    cube(p.book, [-w / 2 + 0.2, -0.3], [1.15, 1.18], [0.02, 0.025]),
  ],
  stool: (p, w, _d, h) => [
    paint(new CylinderGeometry(w / 2, w / 2, 0.06, 10, 1).translate(0, h - 0.03, 0), p.chair),
    paint(new CylinderGeometry(0.025, 0.025, h - 0.06, 6, 1).translate(0, (h - 0.06) / 2, 0), p.metal),
    paint(new CylinderGeometry(w / 2 - 0.04, w / 2 - 0.02, 0.03, 10, 1).translate(0, 0.015, 0), p.metal),
  ],
  // Only drawn while the leather chair's model loads: an office chair, taller.
  executiveChair: (p, w, d, h) => BUILDERS.chair(p, w * 0.8, d * 0.8, h),
  // The lobby directory: a slim totem whose screen (drawn separately) faces +z.
  kiosk: (p, w, d, h) => [
    cube(p.metal, [-w / 2, w / 2], [0, 0.08], [-d / 2, d / 2]),
    cube(p.reception, [-w / 2 + 0.02, w / 2 - 0.02], [0.08, h], [-d / 2 + 0.04, d / 2 - 0.04]),
    cube(p.monitor, [-w / 2 + 0.05, w / 2 - 0.05], [0.3, h - 0.08], [d / 2 - 0.04, d / 2]),
    cube(p.liftTrim, [-w / 2 + 0.02, w / 2 - 0.02], [h - 0.03, h], [-d / 2 + 0.04, d / 2 - 0.04]),
  ],
  // Only drawn while the CEO suite's models load.
  leatherSofa: (p, w, d, h) => BUILDERS.sofa(p, w, d, h),
  loungeChair: (p, w, d, h) => BUILDERS.armchair(p, w, d, h),
  guestChair: (p, w, d, h) => BUILDERS.armchair(p, w, d, h),
  credenza: (p, w, d, h) => [
    cube(p.metal, [-w / 2 + 0.04, w / 2 - 0.04], [0, 0.08], [-d / 2 + 0.04, d / 2 - 0.04]),
    cube(p.reception, [-w / 2, w / 2], [0.08, h], [-d / 2, d / 2]),
    ...[-w / 4, w / 4].map((x) => cube(p.liftTrim, [x - 0.12, x + 0.12], [h - 0.12, h - 0.1], [d / 2 - 0.012, d / 2])),
  ],
  bookcase: (p, w, d, h) => BUILDERS.shelf(p, w, d, h),
  sideTable: (p, w, _d, h) => [
    paint(new CylinderGeometry(w / 2, w / 2, 0.03, 16, 1).translate(0, h - 0.015, 0), p.tableTop),
    paint(new CylinderGeometry(0.025, 0.025, h - 0.03, 6, 1).translate(0, (h - 0.03) / 2, 0), p.deskLeg),
    paint(new CylinderGeometry(w / 2 - 0.08, w / 2 - 0.06, 0.02, 16, 1).translate(0, 0.01, 0), p.deskLeg),
  ],
};

/** One surface of a furniture type: a merged geometry drawn with that surface's material. */
export type KitPart = { surface: Surface; geometry: BufferGeometry };

export type Kit = {
  theme: Theme;
  /** The parts of each type, one per surface it uses. */
  parts: Record<FurnitureType, KitPart[]>;
  /** All the parts of each type merged into one (for measuring; not drawn). */
  geometries: Record<FurnitureType, BufferGeometry>;
};

const kits = new Map<Theme, Kit>();

const WHITE = { r: 1, g: 1, b: 1 } as Color;

function buildKit(theme: Theme): Kit {
  const palette = paletteFor(theme);
  const surfaceOf = surfaceOfRole(palette);
  const parts = {} as Record<FurnitureType, KitPart[]>;
  const geometries = {} as Record<FurnitureType, BufferGeometry>;
  for (const type of FURNITURE_TYPES) {
    const { w, d, h } = FURNITURE_SIZE[type];
    const built = BUILDERS[type](palette, w, d, h);
    const bySurface = new Map<Surface, BufferGeometry[]>();
    for (const g of built) {
      const surface = surfaceOf.get(g.userData.color as Color) ?? "painted";
      // Textured surfaces take their colour from the map: their vertices go white.
      if (!TINTED.has(surface)) paint(g, WHITE);
      // Merge as triangle soup: boxes and cylinders are indexed, icosahedrons are not.
      const soup = g.index ? g.toNonIndexed() : g;
      if (soup !== g) g.dispose();
      const list = bySurface.get(surface) ?? [];
      list.push(soup);
      bySurface.set(surface, list);
    }
    parts[type] = [];
    for (const [surface, list] of bySurface) {
      const merged = mergeGeometries(list);
      list.forEach((g) => g.dispose());
      if (!merged) throw new Error(`furnitureKit: could not merge the ${surface} parts of ${type}`);
      parts[type].push({ surface, geometry: boxUV(merged) });
    }
    const all = mergeGeometries(parts[type].map((p) => p.geometry));
    if (!all) throw new Error(`furnitureKit: could not merge the parts of ${type}`);
    geometries[type] = all;
  }
  return { theme, parts, geometries };
}

/**
 * The kit of a theme, built from `paletteFor(theme)` on first use and kept for the session. At
 * most one kit per theme exists, so a theme change never grows the cache past two kits.
 */
export function kitFor(theme: Theme): Kit {
  let kit = kits.get(theme);
  if (!kit) {
    kit = buildKit(theme);
    kits.set(theme, kit);
  }
  return kit;
}

export type InstanceGroup = {
  type: FurnitureType;
  /** One column-major 4x4 matrix (16 numbers) per placement, in placement order. */
  matrices: number[][];
};

/**
 * Groups the placements of a layout by type, in order of first appearance: one group per
 * distinct type, and the matrix counts add up to the number of placements. Each matrix turns
 * about +y by `rot` quarter turns (or the placement's free `yaw`) and moves to (x, 0, z); the
 * caller adds the floor height. Quarter turns use exact cos and sin.
 */
export function buildInstanceGroups(layout: FloorLayout): InstanceGroup[] {
  const groups = new Map<FurnitureType, InstanceGroup>();
  for (const p of layout.furniture) {
    let group = groups.get(p.type);
    if (!group) {
      group = { type: p.type, matrices: [] };
      groups.set(p.type, group);
    }
    const [c, s] = turn(1, 0, yawOfPlacement(p)).map((v, i) => (i === 0 ? v : -v)) as [number, number];
    group.matrices.push([c, 0, s === 0 ? 0 : -s, 0, 0, 1, 0, 0, s, 0, c, 0, p.x, 0, p.z, 1]);
  }
  return [...groups.values()];
}
