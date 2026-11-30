// The Game Room's kit pieces (level 26), code-built like the rest of the kit (furnitureKit.ts):
// the chess table with its inlaid board, a floor lamp, a bar stool and a high table, the oche and
// the dartboard, the bowling lane with its ball return and ball rack, and the fixed game screens.
// Every piece faces its local +z, stands on y = 0 and keeps inside its `FURNITURE_SIZE` box.
// Colours are palette entries (or tones of one, drawn with a named surface), so both themes work.
//
// What moves is not here: the chess pieces, the darts in the board, the bowled ball and the pins
// are drawn by the games (spec game-room-play). The rack balls are static and drawn here.

import { BoxGeometry, type BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, LatheGeometry, Matrix4, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LANE, PIN_SPOTS } from "../../shared/net/games/bowling/lane";
import type { Builder } from "./furnitureKit";
import { ARCADE, BACK_BAR_SHELVES, BALL_RETURN, BOWLING, CHESS_TABLE, DARTBOARD, GAME_SCREENS, NEON_SIGN } from "./furniture";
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

/**
 * The dartboard's surround: a round black foam ring the board (a model, see modelKit.ts) hangs in
 * the middle of, catching wild darts. Hung by its back face (local -z), centred on the bull.
 */
function dartboard(p: Palette, _w: number, d: number): BufferGeometry[] {
  const back = -d / 2;
  return [zCylinder(p.dartBlack, DARTBOARD.surround, 0, DARTBOARD.bullY, back, back + DARTBOARD.surroundDepth, 48)];
}

/** The oche: a slim brushed steel strip set in the floor. */
const oche = (p: Palette, w: number, d: number, h: number): BufferGeometry[] => [slab(p.doorLeaf, [-w / 2, w / 2], [0, h], [-d / 2, d / 2])];

// --- Bowling ----------------------------------------------------------------------------------

/** Width of one of the lane's 39 boards. */
const BOARD = LANE.width / 39;
/** The x of the centre of board `b` (1 to 39, numbered from the bowler's right, +x). */
const boardX = (b: number): number => LANE.width / 2 - (b - 0.5) * BOARD;

/**
 * The bowling lanes, a pair in one piece from the front of the approach (+z) to the back of the
 * pits (-z): one matte maple approach across both, with two rows of inlaid dots and the foul line;
 * each lane gloss in 39 boards (maple heads, a pine middle, a maple pin deck with ten spot marks),
 * its guide dots and seven arrows, black rounded gutters edged with a cyan LED strip, its pit with
 * a black curtain; black capping each side and the wider division capping between the lanes, the
 * kickbacks beside the pin decks with an LED line, one masking unit across both lane ends (its
 * picture is a game screen, L26-MASK) lit from below, the pinsetter housing and the back wall.
 */
function bowlingLane(p: Palette, w: number, d: number, h: number): BufferGeometry[] {
  const S = BOWLING.surfaceY;
  const front = d / 2;
  const foul = BOWLING.foulZ;
  const head = foul - LANE.length;
  const deckFrom = head + 0.9;
  const deckEnd = head - BOWLING.deck;
  const pitEnd = deckEnd - BOWLING.pit;
  const back = -d / 2;
  const lane = LANE.width / 2;
  const gutter = lane + LANE.gutter;
  const heads = foul - 4.57;
  const kick = head + 0.3;
  const mask = head - BOWLING.masking.behindHeadPin;
  const { y0: my0, y1: my1 } = BOWLING.masking;
  const half = w / 2;
  const out: BufferGeometry[] = [];

  // The approach: maple boards across the pair, satin, with the foul line across it all.
  const nApproach = Math.round(w / (BOARD * 2));
  const aw = w / nApproach;
  for (let i = 0; i < nApproach; i++) {
    const x0 = -half + i * aw;
    out.push(slab(board(p.laneMaple, i + 101, 0.07), [x0, x0 + aw], [0, S], [foul, front], "powder"));
  }
  const seam = (x: number, z0: number, z1: number, c: Color, surface: "lacquer" | "powder") =>
    out.push(flat(c, [[x - 0.0008, z0], [x + 0.0008, z0], [x + 0.0008, z1], [x - 0.0008, z1]], S + 0.0006, surface));
  const laneSeam = p.laneMaple.clone().multiplyScalar(0.7);
  for (let i = 1; i < nApproach; i++) seam(-half + i * aw, foul + 0.006, front, laneSeam, "powder");
  out.push(slab(p.laneMark, [-half, half], [0, S + 0.0015], [foul - 0.006, foul + 0.006]));
  const dot = (x: number, z: number, r = 0.011) => out.push(paint(new CylinderGeometry(r, r, 0.002, 8, 1).translate(x, S + 0.0005, z), p.laneMark));

  BOWLING.lanes.forEach((cx, k) => {
    const bx = (b: number) => cx + boardX(b);
    // The lane: 39 boards in three runs (heads, pine, pin deck), under a clear gloss.
    for (let b = 1; b <= 39; b++) {
      const x = bx(b);
      const xs = [x - BOARD / 2, x + BOARD / 2] as const;
      out.push(slab(board(p.laneMaple, b + k * 200, 0.08), xs, [0, S], [heads, foul], "lacquer"));
      out.push(slab(board(p.lanePine, b + 40 + k * 200, 0.09), xs, [0, S], [deckFrom, heads], "lacquer"));
      out.push(slab(board(p.laneDeck, b + 80 + k * 200, 0.06), xs, [0, S], [deckEnd, deckFrom], "lacquer"));
    }
    for (let b = 1; b < 39; b++) seam(cx + lane - b * BOARD, deckEnd, foul, laneSeam, "lacquer");
    // Markings: the approach dots, the guide dots, seven arrows in a V, the pin spots.
    const DOTS = [3, 5, 8, 11, 14, 20, 26, 29, 32, 35, 37];
    for (const z of [foul + 2.3, foul + 3.7]) for (const b of DOTS) dot(bx(b), z);
    for (const b of [3, 5, 8, 11, 14, 26, 29, 32, 35, 37]) dot(bx(b), foul - 2.13, 0.009);
    for (const b of [5, 10, 15, 20, 25, 30, 35]) {
      const dist = 4.88 - (Math.abs(b - 20) / 5) * 0.3;
      const x = bx(b);
      const z = foul - dist;
      out.push(flat(p.laneMark, [[x - 0.016, z + 0.09], [x + 0.016, z + 0.09], [x, z - 0.09]], S + 0.001));
    }
    for (const [x, y] of PIN_SPOTS) dot(cx + x, foul - y, 0.019);
    // Gutters: rounded troughs in black composite, from the foul line into the pit, a cyan LED
    // strip along each outer lip.
    const arc = (c: number) => Array.from({ length: 9 }, (_, i) => [c - (LANE.gutter / 2) * Math.cos((i * Math.PI) / 8), S - 0.026 * Math.sin((i * Math.PI) / 8)] as const);
    for (const s of [-1, 1]) {
      out.push(sweep(p.laneGutter, arc(cx + s * (lane + LANE.gutter / 2)), deckEnd, foul));
      const lip = cx + s * gutter;
      out.push(slab(p.neon, [lip - 0.006, lip + 0.006], [S, S + 0.05], [deckEnd, foul]));
    }
    // The pit: a dark floor and the black curtain in pleats.
    out.push(slab(p.panelDark, [cx - gutter, cx + gutter], [0, 0.004], [pitEnd, deckEnd]));
    const pleats = 14;
    const pw = (2 * gutter) / pleats;
    for (let i = 0; i < pleats; i++) {
      const x0 = cx - gutter + i * pw;
      const z0 = pitEnd + (i % 2 ? 0.015 : 0);
      out.push(slab(p.curtain, [x0, x0 + pw], [0.004, my0], [z0, z0 + 0.025], "fabric"));
    }
  });

  // Capping: black, a little raised, outside each pair edge and between the lanes (wider), from the
  // foul line to the kickbacks; then the kickbacks up to the masking unit, an LED line along each.
  const cappings: [number, number][] = [
    [-half, -half + BOWLING.capping],
    [-BOWLING.division / 2, BOWLING.division / 2],
    [half - BOWLING.capping, half],
  ];
  for (const xs of cappings) {
    out.push(cube(p.metal, xs, [0, S + 0.05], [kick, foul]));
    out.push(cube(p.panelDark, xs, [0, my0], [back, kick]));
    const mid = (xs[0] + xs[1]) / 2;
    out.push(slab(p.neon, [mid - 0.008, mid + 0.008], [my0 - 0.12, my0 - 0.1], [mask, kick + 0.002]));
    // The foul-light posts on the capping at the foul line.
    out.push(slab(p.monitor, [mid - 0.04, mid + 0.04], [S + 0.05, 0.16], [foul - 0.05, foul + 0.05]));
  }

  // The back wall behind the pits.
  out.push(slab(p.monitor, [-half, half], [0, h], [back, pitEnd]));
  // The masking unit across both lane ends (its picture is drawn on its face), a light strip under
  // its front edge (it lights the decks), and the pinsetter housing behind it up to the top.
  out.push(cube(p.panelDark, [-half, half], [my0, my1], [mask - 0.08, mask]));
  out.push(slab(p.lamp, [-half + 0.04, half - 0.04], [my0 - 0.02, my0], [mask - 0.06, mask + 0.01]));
  out.push(slab(p.neon, [-half, half], [my1, my1 + 0.02], [mask - 0.02, mask + 0.004]));
  out.push(slab(p.monitor, [-half, half], [my0 + 0.02, h], [pitEnd, mask - 0.08]));
  return out;
}

/** The ball return: a lacquered base with a steel track on top, its hood toward the pins (-z). */
function ballReturn(p: Palette, w: number, d: number, h: number): BufferGeometry[] {
  const z0 = -d / 2;
  const z1 = d / 2;
  const top = BALL_RETURN.ballY + 0.13;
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

// --- Games for fun ----------------------------------------------------------------------------


/**
 * An upright arcade cabinet facing +z: purple lacquered side panels cut to the classic profile, a
 * black body, a control panel with a joystick and six buttons, the screen (dark until its game is
 * drawn on it, see GameScreens.tsx) and the lit marquee over it, an LED line along the kick plate.
 */
function arcade(p: Palette, w: number, _d: number, h: number): BufferGeometry[] {
  const t = 0.028;
  const shape = new Shape(ARCADE.profile.map(([z, y]) => new Vector2(z, y)));
  const side = (x: number) => {
    const g = new ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 1 });
    // The shape is drawn in (x = z, y): turn it so its x runs along +z, its depth along x.
    return paint(g.rotateY(-Math.PI / 2).translate(x + t, 0, 0), p.ballPurple);
  };
  const inner = w / 2 - t;
  const out: BufferGeometry[] = [side(-w / 2), side(w / 2 - t)];
  // The body between the panels: lower cabinet, the back, the top, the bezel round the screen.
  out.push(cube(p.monitor, [-inner, inner], [0.02, 0.84], [-0.44, 0.27]));
  out.push(slab(p.monitor, [-inner, inner], [0.84, h - 0.01], [-0.45, -0.4]));
  out.push(slab(p.monitor, [-inner, inner], [h - 0.03, h - 0.01], [-0.45, 0.2]));
  out.push(slab(p.neon, [-inner, inner], [0.05, 0.07], [0.28, 0.285]));
  // The control panel, tilted toward the player.
  const panel = slab(p.monitor, [-inner, inner], [-0.02, 0.02], [-0.12, 0.12]).rotateX(0.2).translate(0, 0.95, 0.32);
  out.push(panel);
  out.push(paint(new CylinderGeometry(0.008, 0.008, 0.07, 6, 1).translate(-0.16, 1.0, 0.33), p.metal));
  out.push(paint(new SphereGeometry(0.022, 10, 8).translate(-0.16, 1.04, 0.33), p.dartRed));
  const buttons = [p.ballBlue, p.ballYellow, p.ballLime, p.ballBlue, p.ballYellow, p.ballLime];
  buttons.forEach((c, i) => {
    const x = 0.02 + (i % 3) * 0.07;
    const z = 0.36 - Math.floor(i / 3) * 0.07;
    out.push(paint(new CylinderGeometry(0.014, 0.014, 0.02, 10, 1).translate(x, 0.99 - (0.36 - z) * 0.2, z), c));
  });
  // The screen's frame: a dark glass panel along the slope, the picture drawn just in front of it.
  const [b0, b1] = [ARCADE.screen.bottom, ARCADE.screen.top];
  const len = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]) + 0.06;
  const tilt = Math.atan2(b0[0] - b1[0], b1[1] - b0[1]);
  out.push(slab(p.screenOff, [-inner, inner], [-len / 2, len / 2], [-0.03, -0.004]).rotateX(-tilt).translate(0, (b0[1] + b1[1]) / 2, (b0[0] + b1[0]) / 2));
  // The marquee box: lit from inside, its picture on its face.
  const m = ARCADE.marquee;
  out.push(slab(p.lamp, [-inner, inner], [m.cy - m.h / 2 - 0.02, m.cy + m.h / 2 + 0.02], [m.z - 0.02, m.z - 0.002]));
  return out;
}

/** The pool table's playing bed and pockets (the balls are racked on it). */
export const POOL = { bed: { w: 1.27, d: 2.54 }, y: 0.79, ball: 0.0286 } as const;

/**
 * An 8 ft pool table, long along z: green cloth bed with cushions, walnut rails with brass sights,
 * six black pockets, a walnut body on six square legs; fifteen balls racked at the foot, the cue
 * ball at the head and a cue lying across the head rail.
 */
function poolTable(p: Palette, w: number, d: number): BufferGeometry[] {
  // The rails' top: the balls on the bed stand a little above it.
  const h = POOL.y + 0.035;
  const bx = POOL.bed.w / 2;
  const bz = POOL.bed.d / 2;
  const y = POOL.y;
  const rail = 0.1;
  const out: BufferGeometry[] = [
    // The body and the bed.
    cube(p.cabinet, [-w / 2 + 0.04, w / 2 - 0.04], [0.55, y - 0.01], [-d / 2 + 0.04, d / 2 - 0.04]),
    slab(p.felt, [-bx, bx], [y - 0.02, y], [-bz, bz]),
  ];
  // Rails round the bed, cushions inside them.
  out.push(cube(p.cabinet, [-w / 2, -bx], [y - 0.06, h], [-d / 2, d / 2]));
  out.push(cube(p.cabinet, [bx, w / 2], [y - 0.06, h], [-d / 2, d / 2]));
  out.push(cube(p.cabinet, [-bx, bx], [y - 0.06, h], [-d / 2, -bz]));
  out.push(cube(p.cabinet, [-bx, bx], [y - 0.06, h], [bz, d / 2]));
  const c = 0.045;
  out.push(slab(p.felt, [-bx, -bx + c], [y, h - 0.005], [-bz + 0.08, -0.07]), slab(p.felt, [-bx, -bx + c], [y, h - 0.005], [0.07, bz - 0.08]));
  out.push(slab(p.felt, [bx - c, bx], [y, h - 0.005], [-bz + 0.08, -0.07]), slab(p.felt, [bx - c, bx], [y, h - 0.005], [0.07, bz - 0.08]));
  out.push(slab(p.felt, [-bx + 0.08, bx - 0.08], [y, h - 0.005], [-bz, -bz + c]), slab(p.felt, [-bx + 0.08, bx - 0.08], [y, h - 0.005], [bz - c, bz]));
  // Pockets: black cups at the corners and the middle of each long side.
  for (const [x, z] of [[-bx, -bz], [bx, -bz], [-bx, 0], [bx, 0], [-bx, bz], [bx, bz]] as const)
    out.push(paint(new CylinderGeometry(0.065, 0.06, 0.08, 14, 1).translate(x, h - 0.035, z), p.curtain));
  // Sights on the rails.
  for (const z of [-0.95, -0.32, 0.32, 0.95]) for (const s of [-1, 1]) out.push(slab(p.liftTrim, [s * (bx + rail / 2) - 0.008, s * (bx + rail / 2) + 0.008], [h, h + 0.002], [z - 0.008, z + 0.008]));
  // Six legs.
  for (const s of [-1, 1]) for (const z of [-d / 2 + 0.2, 0, d / 2 - 0.2]) out.push(cube(p.cabinet, [s * (w / 2 - 0.18) - 0.07, s * (w / 2 - 0.18) + 0.07], [0, 0.56], [z - 0.07, z + 0.07]));
  // The rack at the foot: five rows, the 8 in the middle; the cue ball at the head.
  const colours = ["#f2c230", "#2a5bd7", "#d8342c", "#6b2fa0", "#ef7d22", "#1f8a4c", "#7a1f2b", "#111114", "#f2c230", "#2a5bd7", "#d8342c", "#6b2fa0", "#ef7d22", "#1f8a4c", "#7a1f2b"].map((h) => new Color(h));
  const order = [0, 9, 3, 10, 7, 12, 4, 13, 1, 5, 11, 6, 14, 2, 8];
  const r = POOL.ball;
  let n = 0;
  for (let row = 0; row < 5; row++)
    for (let i = 0; i <= row; i++) {
      const x = (i - row / 2) * 2 * r * 1.01;
      const z = -0.635 - row * r * Math.sqrt(3) * 1.01;
      out.push(paint(new SphereGeometry(r, 10, 8).translate(x, y + r, z), colours[order[n++]], "lacquer"));
    }
  out.push(paint(new SphereGeometry(r, 10, 8).translate(0.05, y + r, 0.64), new Color("#f4f1e8"), "lacquer"));
  // The cue, across the head end.
  out.push(paint(new CylinderGeometry(0.0065, 0.014, 1.45, 8, 1).rotateZ(Math.PI / 2).rotateY(0.25).translate(-0.02, y + 0.016, 0.95), p.wood));
  return out;
}

/**
 * A foosball table, long along z: a black cabinet on four legs, green field with white lines and
 * a goal at each end, eight steel rods across it with black handles, and the little players
 * (red and blue, 1-2-5-3 a side) hanging from them.
 */
function foosball(p: Palette, w: number, _d: number, h: number): BufferGeometry[] {
  const cx = 0.36;
  const cz = 0.62;
  const field = 0.66;
  const t = 0.03;
  const out: BufferGeometry[] = [
    cube(p.monitor, [-cx, cx], [0.58, field], [-cz, cz]),
    slab(p.felt, [-cx + t, cx - t], [field, field + 0.004], [-cz + t, cz - t]),
    slab(p.counter, [-cx + t, cx - t], [field + 0.004, field + 0.006], [-0.003, 0.003], "lacquer"),
    // Walls round the field.
    cube(p.monitor, [-cx, -cx + t], [field, h], [-cz, cz]),
    cube(p.monitor, [cx - t, cx], [field, h], [-cz, cz]),
    cube(p.monitor, [-cx + t, cx - t], [field, h], [-cz, -cz + t]),
    cube(p.monitor, [-cx + t, cx - t], [field, h], [cz - t, cz]),
  ];
  // Goals: dark mouths in the end walls.
  for (const s of [-1, 1]) out.push(slab(p.curtain, [-0.1, 0.1], [field + 0.005, field + 0.08], [s * (cz - t) - 0.002, s * (cz - t) + 0.002]));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(cube(p.monitor, [sx * (cx - 0.08) - 0.04, sx * (cx - 0.08) + 0.04], [0, 0.58], [sz * (cz - 0.08) - 0.04, sz * (cz - 0.08) + 0.04]));
  const red = new Color("#c8282e");
  const blue = new Color("#2457c9");
  // Rods from one goal to the other: [count, team (0 red keeps the -z goal)].
  const rods: [number, 0 | 1][] = [[1, 0], [2, 0], [3, 1], [5, 0], [5, 1], [3, 0], [2, 1], [1, 1]];
  const rodY = h - 0.07;
  rods.forEach(([count, team], i) => {
    const z = -cz + 0.1 + (i * (2 * cz - 0.2)) / (rods.length - 1);
    out.push(paint(new CylinderGeometry(0.008, 0.008, w - 0.12, 8, 1).rotateZ(Math.PI / 2).translate(0, rodY, z), p.doorLeaf));
    // The handle on the team's own side.
    const hx = (team === 0 ? -1 : 1) * (w / 2 - 0.05);
    out.push(paint(new CylinderGeometry(0.018, 0.018, 0.1, 10, 1).rotateZ(Math.PI / 2).translate(hx, rodY, z), p.monitor));
    const shirt = team === 0 ? red : blue;
    const shorts = shirt.clone().multiplyScalar(0.45);
    for (let k = 0; k < count; k++) {
      const x = (k - (count - 1) / 2) * ((2 * cx - 0.12) / Math.max(count, 2));
      // A little player on the rod: head above it, shirt round it, legs down to the field.
      out.push(paint(new SphereGeometry(0.013, 8, 6).translate(x, rodY + 0.026, z), new Color("#e8c9a8"), "lacquer"));
      out.push(paint(new BoxGeometry(0.032, 0.06, 0.02).translate(x, rodY - 0.01, z), shirt, "lacquer"));
      out.push(paint(new BoxGeometry(0.024, rodY - 0.04 - (field + 0.012), 0.016).translate(x, (rodY - 0.04 + field + 0.012) / 2, z), shorts, "lacquer"));
    }
  });
  return out;
}

/**
 * A table tennis table, long along z: a satin blue top with white edge and centre lines, the net
 * on its posts across the middle, two folding steel frames on castors, and a bat at each end.
 */
function pingPong(p: Palette, _w: number, d: number): BufferGeometry[] {
  const w = 1.525;
  const top = 0.76;
  const blue = new Color("#1f4f86");
  const white = new Color("#f2f1ec");
  const out: BufferGeometry[] = [slab(blue, [-w / 2, w / 2], [top - 0.025, top], [-d / 2, d / 2], "powder")];
  const line = (x0: number, x1: number, z0: number, z1: number) => out.push(slab(white, [x0, x1], [top, top + 0.001], [z0, z1], "powder"));
  line(-w / 2, -w / 2 + 0.02, -d / 2, d / 2);
  line(w / 2 - 0.02, w / 2, -d / 2, d / 2);
  line(-w / 2, w / 2, -d / 2, -d / 2 + 0.02);
  line(-w / 2, w / 2, d / 2 - 0.02, d / 2);
  line(-0.0015, 0.0015, -d / 2, d / 2);
  // The net: a dark mesh band with a white tape on top, on two clamp posts just outside the sides.
  out.push(slab(p.monitor, [-w / 2 - 0.15, w / 2 + 0.15], [top, top + 0.15], [-0.003, 0.003]));
  out.push(slab(white, [-w / 2 - 0.15, w / 2 + 0.15], [top + 0.135, top + 0.15], [-0.004, 0.004], "powder"));
  for (const s of [-1, 1]) out.push(cube(p.metal, [s * (w / 2 + 0.15) - 0.02, s * (w / 2 + 0.15) + 0.02], [top - 0.04, top + 0.155], [-0.02, 0.02]));
  // Two steel frames under the halves, and castors.
  for (const z of [-0.7, 0.7]) {
    for (const s of [-1, 1]) out.push(cube(p.metal, [s * 0.55 - 0.025, s * 0.55 + 0.025], [0.06, top - 0.025], [z - 0.025, z + 0.025]));
    out.push(cube(p.metal, [-0.55, 0.55], [0.3, 0.35], [z - 0.02, z + 0.02]));
    for (const s of [-1, 1]) out.push(paint(new CylinderGeometry(0.03, 0.03, 0.03, 10, 1).rotateZ(Math.PI / 2).translate(s * 0.55, 0.03, z), p.monitor));
  }
  // A bat at each end: a red blade on a light wooden handle.
  for (const s of [-1, 1]) {
    const z = s * (d / 2 - 0.25);
    out.push(paint(new CylinderGeometry(0.075, 0.075, 0.008, 16, 1).scale(1, 1, 1.1).translate(s * 0.35, top + 0.004, z), p.dartRed));
    out.push(slab(p.wood, [s * 0.35 - 0.014, s * 0.35 + 0.014], [top + 0.001, top + 0.02], [z + s * 0.07, z + s * 0.17]));
  }
  return out;
}

/**
 * An air hockey table, long along z: a black body with a cyan LED line under the rails, a white
 * playing field with the red centre line and blue face-off circles, a goal slot at each end, two
 * mallets (red and blue) and the puck.
 */
function airHockey(p: Palette, w: number, d: number, h0: number): BufferGeometry[] {
  // The rails' top; the mallets' knobs stand a little above it.
  const h = h0 - 0.03;
  const field = h - 0.05;
  const rail = 0.07;
  const white = new Color("#f4f5f7");
  const red = new Color("#d22b33");
  const blue = new Color("#2b63d6");
  const out: BufferGeometry[] = [
    cube(p.monitor, [-w / 2 + 0.04, w / 2 - 0.04], [0.12, field - 0.01], [-d / 2 + 0.04, d / 2 - 0.04]),
    slab(white, [-w / 2 + rail, w / 2 - rail], [field - 0.01, field], [-d / 2 + rail, d / 2 - rail], "lacquer"),
    slab(red, [-w / 2 + rail, w / 2 - rail], [field, field + 0.001], [-0.01, 0.01], "lacquer"),
  ];
  for (const s of [-1, 1]) out.push(slab(blue, [-w / 2 + rail, w / 2 - rail], [field, field + 0.001], [s * d * 0.25 - 0.006, s * d * 0.25 + 0.006], "lacquer"));
  out.push(paint(new CylinderGeometry(0.16, 0.16, 0.001, 32, 1, true).translate(0, field + 0.0006, 0), red, "lacquer"));
  // Rails round the field, an LED line under them, the goal slots.
  out.push(cube(p.monitor, [-w / 2, -w / 2 + rail], [field - 0.06, h], [-d / 2, d / 2]));
  out.push(cube(p.monitor, [w / 2 - rail, w / 2], [field - 0.06, h], [-d / 2, d / 2]));
  for (const s of [-1, 1]) {
    out.push(cube(p.monitor, [-w / 2 + rail, -0.15], [field - 0.06, h], s < 0 ? [-d / 2, -d / 2 + rail] : [d / 2 - rail, d / 2]));
    out.push(cube(p.monitor, [0.15, w / 2 - rail], [field - 0.06, h], s < 0 ? [-d / 2, -d / 2 + rail] : [d / 2 - rail, d / 2]));
    out.push(slab(p.curtain, [-0.15, 0.15], [field - 0.05, field + 0.002], s < 0 ? [-d / 2 + 0.005, -d / 2 + rail] : [d / 2 - rail, d / 2 - 0.005]));
  }
  out.push(slab(p.neon, [-w / 2, w / 2], [field - 0.075, field - 0.065], [-d / 2, d / 2]));
  // Legs.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(cube(p.monitor, [sx * (w / 2 - 0.15) - 0.05, sx * (w / 2 - 0.15) + 0.05], [0, 0.12], [sz * (d / 2 - 0.2) - 0.05, sz * (d / 2 - 0.2) + 0.05]));
  // Mallets and the puck.
  for (const [z, c] of [[-0.62, red], [0.62, blue]] as const) {
    out.push(paint(new CylinderGeometry(0.048, 0.05, 0.022, 18, 1).translate(0.08, field + 0.011, z), c, "lacquer"));
    out.push(paint(new CylinderGeometry(0.018, 0.022, 0.05, 12, 1).translate(0.08, field + 0.047, z), c, "lacquer"));
  }
  out.push(paint(new CylinderGeometry(0.032, 0.032, 0.006, 16, 1).translate(-0.12, field + 0.003, 0.2), p.monitor));
  return out;
}

/** The neon sign's backing: a dark acrylic panel on two steel rods from the ceiling (the lit lettering is drawn on both faces). */
function neonSign(p: Palette, _w: number, _d: number, h: number): BufferGeometry[] {
  const s = NEON_SIGN;
  const top = s.cy + s.h / 2;
  return [
    cube(p.monitor, [-s.w / 2 - 0.03, s.w / 2 + 0.03], [s.cy - s.h / 2 - 0.03, top + 0.03], [-s.t / 2, s.t / 2]),
    ...[-1, 1].map((k) => paint(new CylinderGeometry(0.006, 0.006, h - top - 0.03, 6, 1).translate(k * s.w * 0.38, (top + 0.03 + h) / 2, 0), p.doorLeaf)),
    ...[-1, 1].map((k) => paint(new CylinderGeometry(0.03, 0.03, 0.012, 12, 1).translate(k * s.w * 0.38, h - 0.006, 0), p.metal)),
  ];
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
    slab(p.metal, [-0.6, 0.6], [topY, topY + 0.03], [-0.03, 0.01]),
    ...[-0.52, 0.52].map((x) => paint(new CylinderGeometry(0.008, 0.008, h - topY - 0.03, 6, 1).translate(x, (topY + 0.03 + h) / 2, -0.01), p.doorLeaf)),
    ...[-0.52, 0.52].map((x) => paint(new CylinderGeometry(0.03, 0.03, 0.01, 12, 1).translate(x, h - 0.005, -0.01), p.metal)),
  ];
}

/**
 * The drawing corner's screen: a big 16:9 panel in a thin black edge on a free-standing black
 * panel, on a black plinth, a slim oak ledge under the picture.
 */
function screenStand(p: Palette, w: number, d: number, h: number): BufferGeometry[] {
  const s = GAME_SCREENS.stand;
  return [
    cube(p.metal, [-w / 2 + 0.1, w / 2 - 0.1], [0, 0.08], [-d / 2, d / 2]),
    cube(p.monitor, [-w / 2, w / 2], [0.08, h], [-0.06, 0.06]),
    ...screenFace(p, s, 0.012, s.face - 0.06),
    cube(p.deskTop, [-0.7, 0.7], [s.cy - s.h / 2 - 0.08, s.cy - s.h / 2 - 0.05], [0.06, 0.15]),
  ];
}

/** The Game Room's kit pieces. */
export type GameRoomPiece = Extract<
  FurnitureType,
  | "chessTable"
  | "floorLamp"
  | "barStool"
  | "highTable"
  | "oche"
  | "dartboard"
  | "bowlingLane"
  | "ballReturn"
  | "ballRack"
  | "screenStand"
  | "gameScreen"
  | "scoreScreen"
  | "overheadScreen"
  | "arcade"
  | "poolTable"
  | "foosball"
  | "pingPong"
  | "airHockey"
  | "neonSign"
  | "jukebox"
  | "pinball"
  | "clawMachine"
  | "dartCabinet"
  | "barCounter"
  | "backBar"
  | "beanBag"
  | "sectionalSofa"
  | "poolLight"
  | "pendantLight"
  | "trackSpot"
  | "trophy"
  | "shoeRack"
  | "plantBanana"
  | "plantPalm"
  | "plantMonstera"
  | "plantFern"
  | "chesterfield"
  | "bookcaseTall"
  | "bookcaseSmall"
  | "bankersLamp"
  | "brassFloorLamp"
  | "antiqueSideTable"
  | "globe"
  | "decanter"
  | "dinerBooth"
  | "sportsBag"
  | "drawingTable"
  | "chalkboard"
  | "dartsWall"
  | "barBottles"
  | "cornerBooth"
  | "easel"
  | "accentChair"
  | "pouf"
  | "paintBrushes"
>;

/** Bottle shapes: [radius, height] profiles in metres (body, shoulder, neck, lip), and a pick of glass colours. */
const BOTTLES: { body: number; h: number; neck: number; square?: boolean }[] = [
  { body: 0.04, h: 0.3, neck: 0.012 },
  { body: 0.045, h: 0.26, neck: 0.014 },
  { body: 0.036, h: 0.32, neck: 0.011 },
  { body: 0.05, h: 0.22, neck: 0.016 },
  { body: 0.042, h: 0.28, neck: 0.013, square: true },
];
const GLASS = ["#5b3415", "#7a4a12", "#2f4a2a", "#c9c3b6", "#1d1a17", "#8c2d1e", "#3a2a5a", "#a87a2a"].map((c) => new Color(c));

/** One bottle standing on y = 0: a turned body (or a square one), a shoulder, a neck and a lip. */
function bottle(b: (typeof BOTTLES)[number], c: Color, x: number, y: number, z: number): BufferGeometry {
  const neckH = b.h * 0.32;
  const bodyH = b.h - neckH;
  if (b.square) {
    const body = new BoxGeometry(b.body * 1.6, bodyH, b.body * 1.6).translate(0, bodyH / 2, 0);
    const neck = new CylinderGeometry(b.neck, b.neck * 1.3, neckH, 8, 1).translate(0, bodyH + neckH / 2, 0);
    return paint(mergeGeometries([body.toNonIndexed(), neck.toNonIndexed()])!.translate(x, y, z), c, "lacquer");
  }
  const pts = [new Vector2(0, 0), new Vector2(b.body, 0), new Vector2(b.body, bodyH * 0.92), new Vector2(b.body * 0.55, bodyH), new Vector2(b.neck, bodyH + neckH * 0.25), new Vector2(b.neck, b.h - 0.012), new Vector2(b.neck * 1.25, b.h - 0.008), new Vector2(b.neck * 1.25, b.h), new Vector2(0, b.h)];
  return paint(new LatheGeometry(pts, 10).translate(x, y, z), c, "lacquer");
}

/**
 * The back bar's bottles: a row on each open shelf, mixed shapes and glass, a few gaps, as a
 * stocked bar has them. In the back bar's frame (its front toward +z); the same every time.
 */
function barBottles(): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  let k = 7;
  const next = () => (k = (k * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (const y of BACK_BAR_SHELVES.y) {
    for (let x = -BACK_BAR_SHELVES.half + 0.06; x < BACK_BAR_SHELVES.half - 0.06; x += 0.105 + next() * 0.05) {
      if (next() < 0.12) continue;
      const b = BOTTLES[Math.floor(next() * BOTTLES.length)];
      out.push(bottle(b, GLASS[Math.floor(next() * GLASS.length)], x, y - BACK_BAR_SHELVES.y[0], 0.02 + next() * 0.06));
    }
  }
  // The rows start at the lowest shelf: lift them all there.
  return out.map((g) => g.translate(0, BACK_BAR_SHELVES.y[0], 0));
}

/** A model piece: the kit draws nothing of its own (the model is the piece, modelKit.ts). */
const modelOnly: Builder = () => [];

/** A plant's pot (the plant model stands in it): dark glazed ceramic, slightly tapered, with a rim. */
export const PLANT_POT = { h: 0.42, r: 0.24 } as const;
function plantPot(_p: Palette, w: number): BufferGeometry[] {
  const r = Math.min(PLANT_POT.r, w / 2);
  const glaze = new Color("#232227");
  const soil = new Color("#2b2119");
  return [
    paint(new CylinderGeometry(r, r * 0.82, PLANT_POT.h - 0.03, 28, 1).translate(0, (PLANT_POT.h - 0.03) / 2, 0), glaze, "ceramic"),
    paint(new CylinderGeometry(r * 1.03, r * 1.03, 0.03, 28, 1).translate(0, PLANT_POT.h - 0.015, 0), glaze, "ceramic"),
    paint(new CylinderGeometry(r * 0.93, r * 0.93, 0.01, 24, 1).translate(0, PLANT_POT.h - 0.04, 0), soil),
  ];
}

/**
 * The darts bay's wall: black brick on both faces and its ends, a blackened steel cap along the top
 * and a plinth at the floor. Centred on its footprint, its faces toward +z and -z.
 */
function dartsWall(_p: Palette, w: number, d: number, h: number): BufferGeometry[] {
  const steel = new Color("#151518");
  const white = new Color(1, 1, 1);
  return [
    cube(white, [-w / 2 + 0.008, w / 2 - 0.008], [0.08, h - 0.05], [-d / 2 + 0.008, d / 2 - 0.008], "brick"),
    cube(steel, [-w / 2, w / 2], [h - 0.05, h], [-d / 2, d / 2], "metal"),
    cube(steel, [-w / 2 + 0.005, w / 2 - 0.005], [0, 0.08], [-d / 2 + 0.005, d / 2 - 0.005], "metal"),
  ];
}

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
  arcade,
  poolTable,
  foosball,
  pingPong,
  airHockey,
  neonSign,
  jukebox: modelOnly,
  pinball: modelOnly,
  clawMachine: modelOnly,
  dartCabinet: modelOnly,
  barCounter: modelOnly,
  backBar: modelOnly,
  beanBag: modelOnly,
  sectionalSofa: modelOnly,
  poolLight: modelOnly,
  pendantLight: modelOnly,
  trackSpot: modelOnly,
  trophy: modelOnly,
  shoeRack: modelOnly,
  plantBanana: plantPot,
  plantPalm: plantPot,
  plantMonstera: plantPot,
  plantFern: plantPot,
  chesterfield: modelOnly,
  bookcaseTall: modelOnly,
  bookcaseSmall: modelOnly,
  bankersLamp: modelOnly,
  brassFloorLamp: modelOnly,
  antiqueSideTable: modelOnly,
  globe: modelOnly,
  decanter: modelOnly,
  dinerBooth: modelOnly,
  sportsBag: modelOnly,
  drawingTable: modelOnly,
  chalkboard: modelOnly,
  dartsWall: dartsWall,
  barBottles,
  cornerBooth: modelOnly,
  easel: modelOnly,
  accentChair: modelOnly,
  pouf: modelOnly,
  paintBrushes: modelOnly,
};
