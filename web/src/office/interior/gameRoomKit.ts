// The Game Room's kit pieces (level 26), code-built like the rest of the kit (furnitureKit.ts):
// the chess table with its inlaid board, a floor lamp, a bar stool and a high table, the oche and
// the dartboard, the bowling lane with its ball return and ball rack, and the fixed game screens.
// Every piece faces its local +z, stands on y = 0 and keeps inside its `FURNITURE_SIZE` box.
// Colours are palette entries (or tones of one, drawn with a named surface), so both themes work.
//
// What moves is not here: the chess pieces, the darts in the board, the bowled ball and the pins
// are drawn by the games (spec game-room-play). The rack balls are static and drawn here.

import { type BufferGeometry, CircleGeometry, type Color, CylinderGeometry, LatheGeometry, Matrix4, Quaternion, RingGeometry, SphereGeometry, TorusGeometry, Vector2, Vector3 } from "three";
import { LANE, PIN_SPOTS } from "../../shared/net/games/bowling/lane";
import type { Builder } from "./furnitureKit";
import { BALL_RETURN, BOWLING, CHESS_TABLE, DARTBOARD, GAME_SCREENS } from "./furniture";
import { cube, flat, paint, slab, sweep } from "./kitParts";
import type { Palette } from "./palette";
import type { FurnitureType } from "./types";

/** A repeatable tone in [-1, 1] for the n-th board of a run (no randomness: equal kits). */
const tone = (n: number): number => {
  const s = Math.sin(n * 78.233 + 12.9898) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};
/** A board's colour: its wood, a few percent lighter or darker. */
const board = (c: Color, n: number, amp: number): Color => c.clone().multiplyScalar(1 + amp * tone(n));

/** A cylinder whose axis is z (a disc facing +z), from z0 to z1, centred on (x, y). */
const zCylinder = (c: Color, r: number, x: number, y: number, z0: number, z1: number, seg: number): BufferGeometry =>
  paint(new CylinderGeometry(r, r, z1 - z0, seg, 1).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2), c);

/** A cylinder along x from x0 to x1 at (y, z). */
const xCylinder = (c: Color, r: number, x0: number, x1: number, y: number, z: number, seg: number): BufferGeometry =>
  paint(new CylinderGeometry(r, r, x1 - x0, seg, 1).rotateZ(Math.PI / 2).translate((x0 + x1) / 2, y, z), c);

/** A cylinder along z from z0 to z1 at (x, y). */
const alongZ = (c: Color, r: number, x: number, y: number, z0: number, z1: number, seg: number): BufferGeometry => zCylinder(c, r, x, y, z0, z1, seg);

// --- Chess ------------------------------------------------------------------------------------

/** The low walnut chess table: an inlaid 8 x 8 board of cream and walnut squares in a wood border, on turned legs. */
function chessTable(p: Palette, w: number, d: number, h: number): BufferGeometry[] {
  const { square, border } = CHESS_TABLE;
  const half = 4 * square;
  const inlay = half + border;
  const t = 0.006; // the inlay's depth: the squares and the border are its top
  const out: BufferGeometry[] = [
    // The top under the inlay, and its edge band round it.
    cube(p.cabinet, [-w / 2, w / 2], [h - 0.045, h - t], [-d / 2, d / 2]),
    slab(p.cabinet, [-w / 2 + 0.01, w / 2 - 0.01], [h - t, h], [-d / 2 + 0.01, -inlay]),
    slab(p.cabinet, [-w / 2 + 0.01, w / 2 - 0.01], [h - t, h], [inlay, d / 2 - 0.01]),
    slab(p.cabinet, [-w / 2 + 0.01, -inlay], [h - t, h], [-inlay, inlay]),
    slab(p.cabinet, [inlay, w / 2 - 0.01], [h - t, h], [-inlay, inlay]),
    // The apron under the top.
    cube(p.cabinet, [-w / 2 + 0.05, w / 2 - 0.05], [h - 0.13, h - 0.045], [-d / 2 + 0.05, d / 2 - 0.05]),
  ];
  // The board's border in dark walnut, then the 64 squares.
  for (const [x0, x1, z0, z1] of [
    [-inlay, inlay, -inlay, -half],
    [-inlay, inlay, half, inlay],
    [-inlay, -half, -half, half],
    [half, inlay, -half, half],
  ] as const)
    out.push(slab(p.chessDark, [x0, x1], [h - t, h], [z0, z1]));
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const x0 = -half + i * square;
      const z0 = -half + j * square;
      // a1 (white's left, on +z) is dark.
      out.push(slab((i + j) % 2 === 1 ? p.chessDark : p.chessLight, [x0, x0 + square], [h - t, h], [z0, z0 + square]));
    }
  // Turned legs: a foot, a long taper, a ring, a short bulb under the apron.
  const top = h - 0.13;
  const prof = [
    [0.0, 0.0], [0.021, 0.0], [0.027, 0.018], [0.02, 0.05], [0.015, 0.2], [0.022, 0.25], [0.026, 0.28],
    [0.018, 0.31], [0.016, 0.36], [0.024, 0.39], [0.024, top], [0.0, top],
  ].map(([r, y]) => new Vector2(r, y));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(paint(new LatheGeometry(prof, 8).translate(sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08)), p.cabinet));
  return out;
}

/** A floor lamp: a black foot, a slim brass stem and a linen drum shade lit from inside. */
function floorLamp(p: Palette, w: number, _d: number, h: number): BufferGeometry[] {
  const shade = { y0: h - 0.32, y1: h - 0.02, r0: w / 2 - 0.02, r1: w / 2 - 0.06 };
  return [
    paint(new CylinderGeometry(0.15, 0.16, 0.025, 20, 1).translate(0, 0.0125, 0), p.metal),
    paint(new CylinderGeometry(0.011, 0.011, shade.y1 - 0.06, 8, 1).translate(0, (shade.y1 - 0.06) / 2 + 0.02, 0), p.liftTrim),
    paint(new CylinderGeometry(shade.r1, shade.r0, shade.y1 - shade.y0, 24, 1, true).translate(0, (shade.y0 + shade.y1) / 2, 0), p.sofaAlt),
    // The diffusers closing the drum below and above: they glow.
    paint(new CylinderGeometry(shade.r0 - 0.01, shade.r0 - 0.01, 0.004, 20, 1).translate(0, shade.y0 + 0.01, 0), p.lamp),
    paint(new CylinderGeometry(shade.r1 - 0.01, shade.r1 - 0.01, 0.004, 20, 1).translate(0, shade.y1 - 0.01, 0), p.lamp),
  ];
}

/** A bar stool: a round leather seat on a steel column, a foot ring and a weighted base. */
function barStool(p: Palette, w: number, _d: number, h: number): BufferGeometry[] {
  return [
    paint(new CylinderGeometry(w / 2 - 0.02, w / 2 - 0.03, 0.07, 20, 1).translate(0, h - 0.035, 0), p.chair),
    paint(new CylinderGeometry(0.02, 0.02, h - 0.09, 8, 1).translate(0, (h - 0.09) / 2 + 0.02, 0), p.doorLeaf),
    paint(new TorusGeometry(0.15, 0.009, 6, 20).rotateX(Math.PI / 2).translate(0, 0.3, 0), p.doorLeaf),
    ...[0, 1, 2, 3].map((k) => slab(p.doorLeaf, [-0.15, 0.15], [0.296, 0.304], [-0.006, 0.006]).rotateY((k * Math.PI) / 4)),
    paint(new CylinderGeometry(w / 2 - 0.03, w / 2 - 0.02, 0.025, 20, 1).translate(0, 0.0125, 0), p.metal),
  ];
}

/** A high table: a round light-oak top on a black column and base. */
function highTable(p: Palette, w: number, _d: number, h: number): BufferGeometry[] {
  return [
    paint(new CylinderGeometry(w / 2, w / 2, 0.035, 28, 1).translate(0, h - 0.0175, 0), p.deskTop),
    paint(new CylinderGeometry(0.035, 0.035, h - 0.06, 10, 1).translate(0, (h - 0.06) / 2 + 0.025, 0), p.metal),
    paint(new CylinderGeometry(0.22, 0.24, 0.025, 24, 1).translate(0, 0.0125, 0), p.metal),
  ];
}

// --- Darts ------------------------------------------------------------------------------------

/** Clockwise from the top, as on every board. */
const DART_NUMBERS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const;
/** The regulation radii (metres): bull, outer bull, treble in and out, double in and out. */
const R = { bull: 0.00635, outerBull: 0.0159, trebleIn: 0.099, trebleOut: 0.107, doubleIn: 0.162, doubleOut: DARTBOARD.double } as const;

/**
 * A sisal dartboard: 20 segments in black and cream, the treble and double rings in red and
 * green, the bulls, a thin steel spider and a number ring, on a round walnut cabinet back. Hung by
 * its back face (local -z), the bull at `DARTBOARD.bullY`.
 */
function dartboard(p: Palette, _w: number, d: number): BufferGeometry[] {
  const y = DARTBOARD.bullY;
  const face = DARTBOARD.face;
  const back = -d / 2;
  const at = (g: BufferGeometry, z: number) => g.translate(0, y, z);
  const out: BufferGeometry[] = [
    // The cabinet back, and the board's black rim.
    zCylinder(p.cabinet, 0.31, 0, y, back, back + 0.03, 40),
    zCylinder(p.dartBlack, DARTBOARD.radius, 0, y, back + 0.03, face - 0.0005, 40),
  ];
  const seg = (Math.PI * 2) / 20;
  DART_NUMBERS.forEach((_, i) => {
    const start = Math.PI / 2 - i * seg - seg / 2;
    const even = i % 2 === 0;
    const single = even ? p.dartBlack : p.dartCream;
    const ring = even ? p.dartRed : p.dartGreen;
    const band = (r0: number, r1: number, c: Color) => out.push(paint(at(new RingGeometry(r0, r1, 3, 1, start, seg), face), c));
    band(R.outerBull, R.trebleIn, single);
    band(R.trebleIn, R.trebleOut, ring);
    band(R.trebleOut, R.doubleIn, single);
    band(R.doubleIn, R.doubleOut, ring);
    // The spider's radial wire on this segment's edge, and the segment's number plate.
    const a = start;
    const len = R.doubleOut - R.outerBull;
    const mid = R.outerBull + len / 2;
    out.push(
      slab(p.doorLeaf, [-len / 2, len / 2], [-0.0007, 0.0007], [0, 0.003])
        .rotateZ(a)
        .translate(Math.cos(a) * mid, y + Math.sin(a) * mid, face),
    );
    const c = a + seg / 2;
    const rn = 0.2;
    out.push(
      slab(p.doorLeaf, [-0.011, 0.011], [-0.007, 0.007], [0, 0.002])
        .rotateZ(c - Math.PI / 2)
        .translate(Math.cos(c) * rn, y + Math.sin(c) * rn, face),
    );
  });
  // The bulls, and the spider's round wires.
  out.push(paint(at(new RingGeometry(R.bull, R.outerBull, 20, 1), face), p.dartGreen));
  out.push(paint(at(new CircleGeometry(R.bull, 12), face + 0.0002), p.dartRed));
  for (const r of [R.outerBull, R.trebleIn, R.trebleOut, R.doubleIn, R.doubleOut]) out.push(paint(at(new RingGeometry(r - 0.0007, r + 0.0007, 60, 1), face + 0.003), p.doorLeaf));
  // The number ring: a thin steel band round the double ring's edge.
  out.push(paint(at(new RingGeometry(0.183, 0.186, 60, 1), face + 0.002), p.doorLeaf));
  return out;
}

/** The oche: a slim brushed steel strip set in the floor. */
const oche = (p: Palette, w: number, d: number, h: number): BufferGeometry[] => [slab(p.doorLeaf, [-w / 2, w / 2], [0, h], [-d / 2, d / 2])];

// --- Bowling ----------------------------------------------------------------------------------

/** Width of one of the lane's 39 boards. */
const BOARD = LANE.width / 39;
/** The x of the centre of board `b` (1 to 39, numbered from the bowler's right, +x). */
const boardX = (b: number): number => LANE.width / 2 - (b - 0.5) * BOARD;

/**
 * The bowling lane, one piece from the front of the approach (+z) to the back of the pit (-z):
 * the matte maple approach with two rows of inlaid dots, the foul line and its light posts, the
 * gloss lane in 39 boards (maple heads, a pine middle, a maple pin deck with ten spot marks), the
 * guide dots and the seven arrows, rounded gutters, raised capping, kickbacks, the dark pit and
 * its black curtain, and the masking unit across the end, lit from below, with the pinsetter's
 * housing behind it.
 */
function bowlingLane(p: Palette, w: number, d: number, h: number): BufferGeometry[] {
  const S = BOWLING.surfaceY;
  const front = d / 2;
  const foul = BOWLING.foulZ;
  const head = foul - LANE.length;
  const deckFrom = head + 0.2;
  const deckEnd = head - BOWLING.deck;
  const pitEnd = deckEnd - BOWLING.pit;
  const back = -d / 2;
  const lane = LANE.width / 2;
  const gutter = lane + LANE.gutter;
  const cap = w / 2;
  const heads = foul - 3.0;
  const kick = head + 0.3;
  const mask = head - BOWLING.masking.behindHeadPin;
  const { y0: my0, y1: my1 } = BOWLING.masking;
  const out: BufferGeometry[] = [];

  // The approach: maple boards across the lane and the gutters, satin, a dark trim each side.
  const nApproach = Math.round((2 * gutter) / BOARD);
  const aw = (2 * gutter) / nApproach;
  for (let i = 0; i < nApproach; i++) {
    const x0 = -gutter + i * aw;
    out.push(slab(board(p.laneMaple, i + 101, 0.07), [x0, x0 + aw], [0, S], [foul, front], "powder"));
  }
  for (const s of [-1, 1]) out.push(slab(p.laneGutter, s < 0 ? [-cap, -gutter] : [gutter, cap], [0, S], [foul, front]));

  // The lane: 39 boards in three runs (heads, pine, pin deck), under a clear gloss.
  for (let b = 1; b <= 39; b++) {
    const x = boardX(b);
    const xs = [x - BOARD / 2, x + BOARD / 2] as const;
    out.push(slab(board(p.laneMaple, b, 0.08), xs, [0, S], [heads, foul], "lacquer"));
    out.push(slab(board(p.lanePine, b + 40, 0.09), xs, [0, S], [deckFrom, heads], "lacquer"));
    out.push(slab(board(p.laneDeck, b + 80, 0.06), xs, [0, S], [deckEnd, deckFrom], "lacquer"));
  }

  // The fine seams between the boards, under the same finish (a hair proud, so they never fight it).
  const seam = (x: number, z0: number, z1: number, c: Color, surface: "lacquer" | "powder") =>
    out.push(flat(c, [[x - 0.0008, z0], [x + 0.0008, z0], [x + 0.0008, z1], [x - 0.0008, z1]], S + 0.0006, surface));
  const laneSeam = p.laneMaple.clone().multiplyScalar(0.7);
  for (let b = 1; b < 39; b++) seam(LANE.width / 2 - b * BOARD, deckEnd, foul, laneSeam, "lacquer");
  for (let i = 1; i < nApproach; i++) seam(-gutter + i * aw, foul + 0.006, front, laneSeam, "powder");

  // Markings, a millimetre proud: the foul line, the dots, the arrows, the pin spots.
  out.push(slab(p.laneMark, [-gutter, gutter], [0, S + 0.0015], [foul - 0.006, foul + 0.006]));
  const dot = (x: number, z: number, r = 0.011) => out.push(paint(new CylinderGeometry(r, r, 0.002, 8, 1).translate(x, S + 0.0005, z), p.laneMark));
  const DOTS = [3, 5, 8, 11, 14, 20, 26, 29, 32, 35, 37];
  for (const z of [foul + 2.3, foul + 3.4]) for (const b of DOTS) dot(boardX(b), z);
  for (const b of [3, 5, 8, 11, 14, 26, 29, 32, 35, 37]) dot(boardX(b), foul - 2.0, 0.009);
  // Seven arrows in a V, the middle one farthest down the lane.
  for (const b of [5, 10, 15, 20, 25, 30, 35]) {
    const dist = 4.5 - (Math.abs(b - 20) / 5) * 0.2;
    const x = boardX(b);
    const z = foul - dist;
    out.push(flat(p.laneMark, [[x - 0.016, z + 0.08], [x + 0.016, z + 0.08], [x, z - 0.08]], S + 0.001));
  }
  for (const [x, y] of PIN_SPOTS) dot(x, foul - y, 0.019);

  // Gutters: shallow rounded troughs in a dark composite, from the foul line into the pit.
  const arc = (c: number) => Array.from({ length: 9 }, (_, k) => [c - (LANE.gutter / 2) * Math.cos((k * Math.PI) / 8), S - 0.026 * Math.sin((k * Math.PI) / 8)] as const);
  for (const s of [-1, 1]) out.push(sweep(p.laneGutter, arc(s * (lane + LANE.gutter / 2)), deckEnd, foul));

  // Capping along the lane, then the kickbacks beside the pin deck and the pit.
  for (const s of [-1, 1]) {
    const xs = (s < 0 ? [-cap, -gutter] : [gutter, cap]) as [number, number];
    out.push(cube(p.metal, xs, [0, S + 0.045], [kick, foul]));
    out.push(cube(p.cabinet, xs, [0, my0], [back, kick]));
    // The foul-light posts on the capping at the foul line.
    out.push(slab(p.monitor, xs, [S + 0.045, 0.16], [foul - 0.05, foul + 0.05]));
  }

  // The pit: a dark floor, the black curtain in pleats, the back wall.
  out.push(slab(p.panelDark, [-gutter, gutter], [0, 0.004], [pitEnd, deckEnd]));
  const pleats = 14;
  const pw = (2 * gutter) / pleats;
  for (let i = 0; i < pleats; i++) {
    const x0 = -gutter + i * pw;
    const z0 = pitEnd + (i % 2 ? 0.015 : 0);
    out.push(slab(p.curtain, [x0, x0 + pw], [0.004, my0], [z0, z0 + 0.025], "fabric"));
  }
  out.push(slab(p.monitor, [-cap, cap], [0, h], [back, pitEnd]));

  // The masking unit: a charcoal panel across the lane end with a quiet band of brand colours,
  // a light strip under its front edge (it lights the deck), and the pinsetter's housing behind.
  out.push(cube(p.panelDark, [-cap, cap], [my0, my1], [mask - 0.06, mask]));
  out.push(slab(p.ballLilac, [-cap + 0.05, cap - 0.05], [my1 - 0.14, my1 - 0.1], [mask, mask + 0.003]));
  out.push(slab(p.ballBlue, [-cap + 0.05, cap - 0.05], [my1 - 0.17, my1 - 0.16], [mask, mask + 0.003]));
  [p.ballPurple, p.ballBlue, p.ballLime, p.ballYellow, p.ballLilac].forEach((c, i) => {
    const x = cap - 0.12 - (4 - i) * 0.07;
    out.push(slab(c, [x - 0.025, x + 0.025], [my0 + 0.08, my0 + 0.13], [mask, mask + 0.003]));
  });
  out.push(slab(p.lamp, [-gutter, gutter], [my0 - 0.015, my0], [mask - 0.05, mask + 0.01]));
  out.push(slab(p.monitor, [-cap, cap], [my0 + 0.02, h], [pitEnd, mask - 0.06]));
  return out;
}

/** The ball return: a lacquered base with a steel track on top, its hood toward the pins (-z). */
function ballReturn(p: Palette, w: number, d: number, h: number): BufferGeometry[] {
  const z0 = -d / 2;
  const z1 = d / 2;
  const top = BALL_RETURN.trackY;
  const hood = z0 + 0.25;
  const out: BufferGeometry[] = [
    slab(p.metal, [-w / 2 + 0.03, w / 2 - 0.03], [0, 0.06], [z0 + 0.04, z1 - 0.04]),
    cube(p.counter, [-w / 2, w / 2], [0.06, top - 0.12], [z0 + 0.02, z1]),
    // The track bed and its two steel rails.
    cube(p.metal, [-0.12, 0.12], [top - 0.12, top - 0.07], [hood, z1 - 0.02]),
    alongZ(p.doorLeaf, 0.012, -0.065, top - 0.04, hood, z1 - 0.04, 8),
    alongZ(p.doorLeaf, 0.012, 0.065, top - 0.04, hood, z1 - 0.04, 8),
    // A stop at the end of the track.
    xCylinder(p.doorLeaf, 0.012, -0.08, 0.08, top - 0.02, z1 - 0.04, 8),
  ];
  for (const z of [hood + 0.15, (hood + z1) / 2, z1 - 0.1]) for (const s of [-1, 1]) out.push(slab(p.doorLeaf, [s * 0.065 - 0.006, s * 0.065 + 0.006], [top - 0.07, top - 0.04], [z - 0.006, z + 0.006]));
  // The hood: a purple dome over where the ball comes up, its dark mouth toward the track.
  const r = w / 2 - 0.06;
  out.push(paint(new SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, (h - (top - 0.12)) / r, 1).translate(0, top - 0.12, z0 + r + 0.02), p.ballPurple));
  out.push(cube(p.monitor, [-0.14, 0.14], [top - 0.1, top + 0.12], [z0 + r + 0.02, z0 + 2 * r + 0.04]));
  return out;
}

/** The five rack balls, in brand colours, each with its thumb and two finger holes. */
function ballRack(p: Palette, w: number, d: number): BufferGeometry[] {
  const rail = { y: 0.5, z: 0.07, r: 0.012 };
  const Rb = LANE.ballRadius;
  const cy = rail.y + Math.sqrt((Rb + rail.r) ** 2 - rail.z ** 2);
  const out: BufferGeometry[] = [
    // Two end frames, a base and two steel rails along the top.
    ...[-1, 1].map((s) => cube(p.metal, s < 0 ? [-w / 2, -w / 2 + 0.04] : [w / 2 - 0.04, w / 2], [0, rail.y + 0.03], [-d / 2 + 0.02, d / 2 - 0.02])),
    slab(p.metal, [-w / 2 + 0.04, w / 2 - 0.04], [0.04, 0.07], [-0.1, 0.1]),
    xCylinder(p.doorLeaf, rail.r, -w / 2 + 0.04, w / 2 - 0.04, rail.y, -rail.z, 8),
    xCylinder(p.doorLeaf, rail.r, -w / 2 + 0.04, w / 2 - 0.04, rail.y, rail.z, 8),
  ];
  const holes = [new Vector3(0, 0.7, 0.71), new Vector3(-0.2, 0.93, 0.31), new Vector3(0.2, 0.93, 0.31)].map((v) => v.normalize());
  const up = new Vector3(0, 1, 0);
  const balls = [p.ballPurple, p.ballBlue, p.ballLime, p.ballYellow, p.ballLilac];
  balls.forEach((c, i) => {
    const x = (i - 2) * 0.25;
    const spin = (i - 2) * 0.35; // each ball turned a little, so the holes do not all line up
    out.push(paint(new SphereGeometry(Rb, 16, 12).translate(x, cy, 0), c));
    holes.forEach((n0, k) => {
      const n = n0.clone().applyAxisAngle(up, spin);
      const r = k === 0 ? 0.0125 : 0.0105;
      const g = new CylinderGeometry(r, r, 0.004, 10, 1).applyMatrix4(new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(up, n)));
      out.push(paint(g.translate(x + n.x * (Rb - 0.0012), cy + n.y * (Rb - 0.0012), n.z * (Rb - 0.0012)), p.laneMark));
    });
  });
  return out;
}

// --- Screens ----------------------------------------------------------------------------------

/** A screen face (dark until a game draws on it) in a slim black bezel, at `cy`, its face at `face`. */
function screenFace(p: Palette, s: { w: number; h: number; cy: number; face: number }, bezel: number, depth: number): BufferGeometry[] {
  return [
    cube(p.monitor, [-s.w / 2 - bezel, s.w / 2 + bezel], [s.cy - s.h / 2 - bezel, s.cy + s.h / 2 + bezel], [s.face - depth, s.face - 0.004]),
    slab(p.screenOff, [-s.w / 2, s.w / 2], [s.cy - s.h / 2, s.cy + s.h / 2], [s.face - 0.006, s.face]),
  ];
}

/** A wall screen hung by its back face (local -z): a bracket and the screen in its bezel. */
const wallScreen = (s: { w: number; h: number; cy: number; face: number }) => (p: Palette, _w: number, d: number): BufferGeometry[] => [
  slab(p.metal, [-0.15, 0.15], [s.cy - 0.12, s.cy + 0.12], [-d / 2, -d / 2 + 0.02]),
  ...screenFace(p, s, 0.02, s.face + d / 2 - 0.02),
];

/** The bowling score: a screen hung from the ceiling on two steel rods. */
function overheadScreen(p: Palette, _w: number, _d: number, h: number): BufferGeometry[] {
  const s = GAME_SCREENS.overhead;
  const topY = s.cy + s.h / 2 + 0.02;
  return [
    ...screenFace(p, s, 0.02, 0.07),
    slab(p.metal, [-0.42, 0.42], [topY, topY + 0.03], [-0.03, 0.01]),
    ...[-0.36, 0.36].map((x) => paint(new CylinderGeometry(0.008, 0.008, h - topY - 0.03, 6, 1).translate(x, (topY + 0.03 + h) / 2, -0.01), p.doorLeaf)),
    ...[-0.36, 0.36].map((x) => paint(new CylinderGeometry(0.03, 0.03, 0.01, 12, 1).translate(x, h - 0.005, -0.01), p.metal)),
  ];
}

/**
 * The drawing corner's screen: a big 16:9 panel in a thin black edge on a free-standing white
 * panel (like the Meeting floor's S4), on a black plinth, a slim oak ledge under the picture.
 */
function screenStand(p: Palette, w: number, d: number, h: number): BufferGeometry[] {
  const s = GAME_SCREENS.stand;
  return [
    cube(p.metal, [-w / 2 + 0.1, w / 2 - 0.1], [0, 0.08], [-d / 2, d / 2]),
    cube(p.counter, [-w / 2, w / 2], [0.08, h], [-0.06, 0.06]),
    ...screenFace(p, s, 0.012, s.face - 0.06),
    cube(p.deskTop, [-0.7, 0.7], [s.cy - s.h / 2 - 0.08, s.cy - s.h / 2 - 0.05], [0.06, 0.15]),
  ];
}

/** The Game Room's kit pieces. */
export type GameRoomPiece = Extract<
  FurnitureType,
  "chessTable" | "floorLamp" | "barStool" | "highTable" | "oche" | "dartboard" | "bowlingLane" | "ballReturn" | "ballRack" | "screenStand" | "gameScreen" | "scoreScreen" | "overheadScreen"
>;

export const GAME_ROOM_BUILDERS: Record<GameRoomPiece, Builder> = {
  chessTable,
  floorLamp,
  barStool,
  highTable,
  oche,
  dartboard,
  bowlingLane,
  ballReturn,
  ballRack,
  screenStand,
  gameScreen: wallScreen(GAME_SCREENS.game),
  scoreScreen: wallScreen(GAME_SCREENS.score),
  overheadScreen,
};
