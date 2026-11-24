// The furniture kit: every furniture type built from parts, grouped by the surface each part is
// made of (oak, walnut, lacquer, metal, fabric, ... see surfaces.ts), one merged geometry per
// surface with UVs in metres, cached per theme for the whole session (never disposed), plus the
// pure `buildInstanceGroups` that turns a layout into one instance list per type. Larger parts
// get rounded edges, so the pieces catch the light like real furniture.
//
// Every geometry is centred on its footprint with y = 0 on the floor, and faces its local +z (a
// sofa's seat, a screen, a focus pod's opening; a desk's modesty panel and a chair's open side). Sizes come from `FURNITURE_SIZE` and triangle limits from `FURNITURE_TRIANGLES`.

import { lookKey } from "./building";
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry } from "three";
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
  "roundTable",
  "roundCoffeeTable",
  "meetingChair",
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

// --- The planning board ---------------------------------------------------------------------

/** Sticky-note and marker colours (painted: they keep their colour in every theme). */
const NOTE = {
  yellow: new Color("#f3d55b"),
  pink: new Color("#f2a2b6"),
  blue: new Color("#9ccbef"),
  green: new Color("#a9d9a7"),
  orange: new Color("#f5b26b"),
} as const;
const INK = new Color("#26282e");
const INK_BLUE = new Color("#2f5fb3");
const INK_RED = new Color("#c8433a");
const TAPE = new Color("#c4c8ce");
const LABEL = { todo: new Color("#4d5866"), doing: new Color("#d99a1e"), done: new Color("#3c9466") } as const;
const LABEL_TEXT = new Color("#f6f5f1");

/** The board face, in the board's own metres: from `y0` to `y1`, `half` either side of the middle. */
const FACE = { y0: 0.82, y1: 1.82, half: 0.85, front: 0.012 } as const;

/** A flat box on the board's face (6 mm proud at most), turned by `tilt` about its own centre. */
function onFace(c: Color, cx: number, cy: number, w: number, h: number, z0: number, depth: number, tilt = 0): BufferGeometry {
  return paint(new BoxGeometry(w, h, depth).rotateZ(tilt).translate(cx, cy, z0 + depth / 2), c);
}

/**
 * A sticky note at (cx, cy), slightly turned, with `lines` strokes of marker on it (the last one
 * shorter), and a tick across it when the task is done.
 */
function stickyNote(c: Color, cx: number, cy: number, tilt: number, lines: number, done = false): BufferGeometry[] {
  const size = 0.115;
  const z = FACE.front;
  const out = [paint(new BoxGeometry(size, size, 0.003).rotateZ(tilt).translate(cx, cy, z + 0.0015), c)];
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const place = (g: BufferGeometry, lx: number, ly: number) => g.rotateZ(tilt).translate(cx + lx * cos - ly * sin, cy + lx * sin + ly * cos, 0);
  for (let k = 0; k < lines; k++) {
    const len = k === lines - 1 ? 0.045 : 0.075;
    const ly = 0.03 - k * 0.022;
    const lx = -size / 2 + 0.018 + len / 2;
    out.push(place(paint(new BoxGeometry(len, 0.006, 0.001).translate(0, 0, z + 0.0035), INK), lx, ly));
  }
  if (done) {
    // A green tick in the lower right corner: a short stroke and a long one.
    out.push(place(paint(new BoxGeometry(0.018, 0.006, 0.001).rotateZ(-Math.PI / 4).translate(0, 0, z + 0.0035), LABEL.done), 0.022, -0.036));
    out.push(place(paint(new BoxGeometry(0.036, 0.006, 0.001).rotateZ(Math.PI / 4).translate(0, 0, z + 0.0035), LABEL.done), 0.04, -0.028));
  }
  return out;
}

/** A pen lying along x in the tray: a body and a cap of its ink colour. */
function marker(body: Color, ink: Color, cx: number, y: number, z: number): BufferGeometry[] {
  const along = (r: number, len: number, x: number, c: Color) => paint(new CylinderGeometry(r, r, len, 8, 1).rotateZ(Math.PI / 2).translate(x, y, z), c);
  return [along(0.009, 0.1, cx, body), along(0.0095, 0.03, cx + 0.065, ink)];
}

/** The planning board: see `BUILDERS.whiteboard`. Faces +z, centred on its footprint. */
function planningBoard(p: Palette, w: number, d: number): BufferGeometry[] {
  const alu = p.doorLeaf;
  const { y0, y1, half, front } = FACE;
  const out: BufferGeometry[] = [
    // The enamel face and its slim aluminium frame.
    cube(p.counter, [-half, half], [y0, y1], [-0.012, front]),
    cube(alu, [-half - 0.03, half + 0.03], [y1, y1 + 0.035], [-0.02, 0.02]),
    cube(alu, [-w / 2, -half - 0.01], [0.07, y1 + 0.035], [-0.02, 0.02]),
    cube(alu, [half + 0.01, w / 2], [0.07, y1 + 0.035], [-0.02, 0.02]),
    // The pen tray along the bottom edge, with a lip.
    cube(alu, [-half, half], [y0 - 0.035, y0], [-0.02, 0.075]),
    onFace(alu, 0, y0 + 0.006, half * 2, 0.012, 0.07, 0.005),
    // Feet across the posts, on castors.
    cube(p.metal, [-w / 2, -half - 0.01], [0.04, 0.08], [-d / 2 + 0.02, d / 2 - 0.02]),
    cube(p.metal, [half + 0.01, w / 2], [0.04, 0.08], [-d / 2 + 0.02, d / 2 - 0.02]),
  ];
  for (const x of [-(w / 2 - 0.037), w / 2 - 0.037]) for (const z of [-d / 2 + 0.06, d / 2 - 0.06]) out.push(castor(p.metal, x, z));

  // The heading: the sprint's name in marker, top left, and its dates on the right.
  out.push(onFace(INK, -half + 0.2, y1 - 0.075, 0.26, 0.026, front, 0.001));
  out.push(onFace(INK, -half + 0.4, y1 - 0.075, 0.08, 0.026, front, 0.001));
  out.push(onFace(INK_BLUE, half - 0.14, y1 - 0.075, 0.18, 0.012, front, 0.001));

  // Three columns split by thin tape, a coloured magnetic label on each.
  const colW = (half * 2) / 3;
  const top = y1 - 0.15;
  for (const x of [-colW / 2, colW / 2]) out.push(onFace(TAPE, x, (y0 + top) / 2 + 0.01, 0.006, top - y0 - 0.04, front, 0.0008));
  const cols = [LABEL.todo, LABEL.doing, LABEL.done];
  cols.forEach((c, i) => {
    const cx = -colW + i * colW;
    out.push(onFace(c, cx - colW / 2 + 0.13, top - 0.02, 0.2, 0.05, front, 0.004));
    out.push(onFace(LABEL_TEXT, cx - colW / 2 + 0.11, top - 0.02, 0.1 + (i === 1 ? -0.03 : 0), 0.008, front + 0.004, 0.001));
  });

  // The cards: four waiting, three in progress, three done (ticked).
  const row = (k: number) => top - 0.14 - k * 0.155;
  const todo: [Color, number, number, number][] = [
    [NOTE.yellow, -0.065, 0, 3], [NOTE.pink, 0.07, 0, 2],
    [NOTE.yellow, -0.065, 1, 2], [NOTE.blue, 0.07, 1, 3],
    [NOTE.orange, -0.065, 2, 2],
  ];
  const doing: [Color, number, number, number][] = [
    [NOTE.blue, -0.065, 0, 3], [NOTE.yellow, 0.07, 0, 2],
    [NOTE.pink, -0.065, 1, 3],
  ];
  const done: [Color, number, number, number][] = [
    [NOTE.green, -0.065, 0, 2], [NOTE.green, 0.07, 0, 3],
    [NOTE.yellow, -0.065, 1, 2], [NOTE.green, 0.07, 1, 2],
  ];
  const tilts = [0.03, -0.025, 0.012, -0.04, 0.022, -0.012];
  [todo, doing, done].forEach((cards, i) => {
    const cx = -colW + i * colW;
    cards.forEach(([c, dx, k, lines], n) => out.push(...stickyNote(c, cx + dx, row(k), tilts[(n + i) % tilts.length], lines, i === 2)));
  });

  // In the tray: three markers and an eraser.
  const ty = y0 + 0.01;
  out.push(...marker(INK, INK, -0.52, ty, 0.03), ...marker(LABEL_TEXT, INK_BLUE, -0.36, ty, 0.04), ...marker(LABEL_TEXT, INK_RED, -0.2, ty, 0.03));
  out.push(cube(p.metal, [0.42, 0.56], [y0, y0 + 0.028], [0.012, 0.052]));
  return out;
}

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
  // The Meeting floor's round table (its model, round_table.glb, is drawn instead: see
  // modelKit.ts): an oak top on a wide drum base.
  roundTable: (p, w, _d, h) => [
    paint(new CylinderGeometry(w / 2, w / 2, 0.05, 48, 1).translate(0, h - 0.025, 0), p.deskTop),
    paint(new CylinderGeometry(0.95, 1.05, h - 0.05, 32, 1).translate(0, (h - 0.05) / 2, 0), p.deskTop),
  ],
  // The huddle corner's round coffee table (drawn from coffee_table_round.glb): a walnut disc on a stem.
  roundCoffeeTable: (p, w, _d, h) => [
    paint(new CylinderGeometry(w / 2, w / 2, 0.04, 32, 1).translate(0, h - 0.02, 0), p.cabinet),
    paint(new CylinderGeometry(0.06, 0.06, h - 0.04, 8, 1).translate(0, (h - 0.04) / 2, 0), p.metal),
  ],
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
  // A booth sofa: two seats in a high upholstered back and side wings (no roof, nothing in front),
  // the back channel-tufted in vertical panels with dark seams, oak caps along the top edges, on
  // four oak legs. Two face each other across a coffee table as a meeting nook (layout.ts).
  booth: (p, w, d, h) => {
    const legH = 0.12;
    const back = 0.14; // the back shell's thickness
    const wing = 0.1; // each side wing's thickness
    const cap = 0.02;
    const seam = 0.012;
    const seatTop = POD.seat.y;
    const xi = w / 2 - wing;
    const zb = -d / 2 + back;
    const zf = d / 2 - 0.02;
    /** `n` panels side by side over [a, b], a seam between each. */
    const panels = (a: number, b: number, n: number): Span[] =>
      Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n + (i ? seam / 2 : 0), a + ((b - a) * (i + 1)) / n - (i < n - 1 ? seam / 2 : 0)] as const);
    const legs: Span[] = [
      [-w / 2 + 0.04, -w / 2 + 0.1],
      [w / 2 - 0.1, w / 2 - 0.04],
    ];
    return [
      // Oak legs at the four corners.
      ...legs.flatMap((x) => [cube(p.wood, x, [0, legH], [-d / 2 + 0.04, -d / 2 + 0.1]), cube(p.wood, x, [0, legH], [d / 2 - 0.1, d / 2 - 0.04])]),
      // The back shell and the wings, upholstered outside.
      cube(p.booth, [-w / 2, w / 2], [legH, h - cap], [-d / 2, zb - 0.03]),
      cube(p.booth, [-w / 2, -xi], [legH, h - cap], [-d / 2, zf]),
      cube(p.booth, [xi, w / 2], [legH, h - cap], [-d / 2, zf]),
      // Oak caps along the top of the back and the wings.
      cube(p.wood, [-w / 2, w / 2], [h - cap, h], [-d / 2, zb - 0.03]),
      cube(p.wood, [-w / 2, -xi], [h - cap, h], [-d / 2, zf]),
      cube(p.wood, [xi, w / 2], [h - cap, h], [-d / 2, zf]),
      // The inside of the back: dark seams behind channel-tufted panels.
      cube(p.panelDark, [-xi, xi], [seatTop, h - cap - 0.04], [zb - 0.03, zb - 0.015]),
      ...panels(-xi, xi, 6).map((x) => cube(p.booth, x, [seatTop, h - cap - 0.04], [zb - 0.015, zb])),
      // The seat base, two seat cushions and a long back cushion.
      cube(p.booth, [-xi, xi], [legH, seatTop - 0.08], [zb, zf]),
      ...panels(-xi + 0.01, xi - 0.01, 2).map((x) => cube(p.sofaAlt, x, [seatTop - 0.08, seatTop], [zb + 0.1, zf])),
      cube(p.sofaAlt, [-xi + 0.01, xi - 0.01], [seatTop - 0.02, seatTop + 0.5], [zb, zb + 0.1]),
    ];
  },
  fridge: (p, w, d, h) => [
    cube(p.counter, [-w / 2, w / 2], [0, h], [-d / 2, d / 2 - 0.02]),
    cube(p.doorLeaf, [-w / 2 + 0.02, w / 2 - 0.02], [0.02, h - 0.02], [d / 2 - 0.02, d / 2]),
    cube(p.metal, [w / 2 - 0.1, w / 2 - 0.07], [0.9, 1.5], [d / 2 - 0.02, d / 2]),
  ],
  // A rolling planning board: a white enamel face in a slim brushed aluminium frame on castor
  // feet, laid out as a task board (To do, Doing, Done) with sticky-note cards, and a marker tray.
  whiteboard: (p, w, d) => planningBoard(p, w, d),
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
  meetingChair: (p, w, d, h) => BUILDERS.armchair(p, w, d, h),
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

const kits = new Map<string, Kit>();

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
  // Keyed by the look too: a department's colours are baked into its kit's vertex colours.
  const key = lookKey(theme);
  let kit = kits.get(key);
  if (!kit) {
    kit = buildKit(theme);
    kits.set(key, kit);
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
