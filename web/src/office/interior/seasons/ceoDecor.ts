// Where the CEO office's seasonal decor goes. Pure: no React, no three.js. Coordinates are HQ-local
// metres on the CEO floor (level 27, Plate_2), y up from the floor; the big window is the +z face
// (z = 10.1 at the glass), the lift is behind the Core at -z, the lounge is west (-x) and the glass
// meeting room east (+x). See specialLayout.ts for the furniture this works around.
//
// The decor keeps out of every aisle the people and agents walk (lift to desk down x = 0, the
// approaches to the lounge, the meeting room and the bar): floor pieces stand in corners, against
// the glass and in the open bays beside the Core. Every floor piece carries a collider radius.

import type { Dusk } from "./DuskGlass";
import type { Glow } from "./GlowField";
import type { SeasonModel } from "./models";
import type { Candle, Thread } from "./Floaters";
import type { Bat } from "./PaperBats";
import type { Season } from "./season";
import type { SnowBand } from "./Snowfall";
import type { Drift } from "./SnowDrifts";
import { canopy, curtain, spiral, type Strand, swags, type V3 } from "./strands";
import type { TreeCone } from "./TreeTrim";

export type PropPlace = {
  model: SeasonModel;
  x: number;
  z: number;
  /** Height of the piece's base above the floor (on a table, a shelf). */
  y?: number;
  /** Facing (radians about +y): where the model's front (+z) looks. */
  yaw?: number;
  /** Tilt about the facing direction (a candy cane laid flat). */
  roll?: number;
  /** Tilt about x before the facing (-PI/2 lays an upright, forward-facing model flat on its back). */
  pitch?: number;
  /** Times the model's registered size. */
  scale?: number;
  /** Keeps people this far from its centre (metres); floor pieces only. */
  collide?: number;
  /** Bobs gently in the air (the ghost). */
  float?: boolean;
};

export type CeoDecor = {
  props: PropPlace[];
  strands: Strand[];
  glows: Glow[];
  bats: Bat[];
  /** The dressed Christmas tree: its cone (baubles) and its lights. */
  tree: { cone: TreeCone; baubles: number; colors: readonly string[]; lights: V3[]; lightColors: readonly string[] } | null;
  snow: SnowBand | null;
  /** How bright the room's baked light is kept (1 as baked); dimmed so the glows carry the room. */
  mood: number;
  /** Snow lying on the floor, snow falling inside the room, low fog over the floor. */
  drifts: Drift[];
  indoorSnow: SnowBand | null;
  fog: string | null;
  /** Candles floating in the air, and threads hanging things from the ceiling. */
  candles: Candle[];
  threads: Thread[];
  /** The evening tint on the glass. */
  dusk: Dusk;
  /** The ceiling's light strips while the player is in the room: low and warm, so the decor's lights lead. */
  fixtures: string;
  /** Exposure while the player is in the room (times the grade's): the lights are not tone mapped, so they stay bright. */
  exposure: number;
};

/** The glass faces, just inside the panes. */
export const GLASS = 10.06;
/** Ceiling clear height of the CEO office (see `clearHeight`); a test keeps the two equal. */
export const CEO_CLEAR = 3.56;

/** The yaw that turns a model at (x, z) to face the point (tx, tz). */
export const facing = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

/** A small seeded random, so the decor is the same on every visit. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Glows ------------------------------------------------------------------------------------

/** A candle flame: a bright tall core and a soft warm halo, flickering. */
function flame(x: number, y: number, z: number, size = 1): Glow[] {
  return [
    { x, y, z, w: 0.06 * size, h: 0.12 * size, color: "#ffd08a", strength: 3, mode: "flicker" },
    { x, y, z, w: 0.7 * size, color: "#ff9a3c", strength: 1.1, mode: "flicker" },
  ];
}

/** A pool of light on the floor (or a table) around a source. */
const pool = (x: number, z: number, r: number, color: string, strength = 0.9, y = 0.015): Glow => ({ x, y, z, w: r * 2, color, strength, flat: true, mode: "flicker" });

/** A jack-o'-lantern's inner glow, its halo, and the light it throws round it. */
function lanternGlow(x: number, y: number, z: number, h: number): Glow[] {
  return [
    { x, y: y + h * 0.45, z, w: h * 2.6, color: "#ff7a1a", strength: 1.6, mode: "flicker" },
    pool(x, z, 0.95, "#ff7a1a", 1.1, y + 0.01),
  ];
}

/** Points scattered over the room's open air, clear of the meeting room's glass box and the walls. */
function scatter(n: number, seed: number, y0: number, y1: number): [number, number, number][] {
  const r = rng(seed);
  const out: [number, number, number][] = [];
  let guard = 0;
  while (out.length < n && guard++ < n * 50) {
    const x = -8.6 + r() * 13.2;
    const z = -3.6 + r() * 12.4;
    if (x > 4.6 && z < 4.0) continue; // the meeting room
    if (-x + z > 14.6 || x + z > 14.6) continue; // the front diagonals (and the tree's corner)
    if (Math.abs(x) < 1.8 && z > 5.2 && z < 8.0) continue; // over the CEO's head
    if (out.some(([px, , pz]) => Math.hypot(px - x, pz - z) < 0.95)) continue;
    out.push([x, y0 + r() * (y1 - y0), z]);
  }
  return out;
}

/** A ring of points round the room at radius `r` (clamped inside the glass), for a canopy's ends. */
function ring(n: number, r: number, cz = 1.4): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.2;
    let x = Math.sin(a) * r;
    let z = cz + Math.cos(a) * r;
    // Keep inside the octagon (straight faces at 9.8, diagonals at 15.9).
    const k = Math.min(1, 9.8 / Math.max(Math.abs(x), Math.abs(z)), 15.9 / (Math.abs(x) + Math.abs(z)));
    x *= k;
    z *= k;
    out.push([x, z]);
  }
  return out;
}

/** Soft light washing up a wall from the floor (a hidden uplight), facing `yaw`. */
const wash = (x: number, z: number, yaw: number, color: string, w = 1.5, h = 3.2, strength = 0.45): Glow => ({ x, y: h / 2 - 0.1, z, w, h, color, strength, wall: yaw, mode: "swell" });

// --- Bats -------------------------------------------------------------------------------------

/**
 * A flock of paper bats rising across a flat surface from `a` to `b` (in its own u, v: along it
 * and up), smaller as they get further, as if flying away. `place` maps (u, v) to the room.
 */
function flock(n: number, a: [number, number], b: [number, number], spread: number, seed: number, place: (u: number, v: number) => { x: number; y: number; z: number; yaw: number }): Bat[] {
  const r = rng(seed);
  const out: Bat[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    // A rising arc with scatter round it.
    const u = a[0] + (b[0] - a[0]) * t + (r() - 0.5) * spread;
    const v = a[1] + (b[1] - a[1]) * (t * t * 0.6 + t * 0.4) + (r() - 0.5) * spread * 0.8;
    const p = place(u, v);
    out.push({ ...p, roll: (r() - 0.5) * 0.9 + (b[1] > a[1] ? 0.15 : 0), span: 0.42 - 0.26 * t + (r() - 0.5) * 0.06 });
  }
  return out;
}

// --- Halloween --------------------------------------------------------------------------------

const ORANGE = "#ff7a1a";
const PURPLE = "#9b4dff";
const AMBER = "#ffb04a";

function halloween(): CeoDecor {
  const props: PropPlace[] = [];
  const glows: Glow[] = [];
  const add = (p: PropPlace) => props.push(p);

  // The pumpkin patch in the front-left window corner: a hay bale with a jack-o'-lantern on it, the
  // carved trio and loose pumpkins round its foot, the cauldron, a crow, a floor candelabra.
  const room = (x: number, z: number) => facing(x, z, -2, 2);
  add({ model: "hay_bale", x: -6.75, z: 8.35, yaw: Math.PI / 4, collide: 0.55 });
  add({ model: "jack_lantern", x: -6.6, z: 8.2, y: 0.46, yaw: room(-6.6, 8.2) });
  glows.push(...lanternGlow(-6.6, 0.46, 8.2, 0.4));
  add({ model: "crow", x: -7.15, z: 8.65, y: 0.46, yaw: room(-7.15, 8.65) + 0.5 });
  add({ model: "pumpkin_trio", x: -5.95, z: 7.45, yaw: room(-5.95, 7.45), collide: 0.4 });
  glows.push(...lanternGlow(-6.15, 0, 7.45, 0.36), ...lanternGlow(-5.7, 0, 7.5, 0.3));
  add({ model: "jack_lantern_glow", x: -5.25, z: 8.25, yaw: room(-5.25, 8.25), collide: 0.22 });
  glows.push(...lanternGlow(-5.25, 0, 8.25, 0.34));
  add({ model: "pumpkin_heirloom", x: -7.35, z: 7.75, yaw: 0.6, collide: 0.18 });
  add({ model: "pumpkin_orange", x: -6.95, z: 7.3, yaw: 2.1, collide: 0.18 });
  add({ model: "pumpkin_pale", x: -7.75, z: 8.05, yaw: 1.2 });
  add({ model: "pumpkin_pale", x: -5.55, z: 8.85, yaw: 0.3, scale: 0.85 });
  add({ model: "cauldron", x: -7.6, z: 7.05, yaw: 0.4, collide: 0.36 });
  // The brew glows green and swells.
  glows.push({ x: -7.6, y: 0.66, z: 7.05, w: 1.3, color: "#5dff7a", strength: 1.3, mode: "swell" }, pool(-7.6, 7.05, 0.95, "#4dff6a", 0.7));
  add({ model: "floor_candelabra", x: -4.95, z: 9.15, yaw: room(-4.95, 9.15), collide: 0.32 });
  for (const [dx, dz] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2], [0, 0]] as const) glows.push(...flame(-4.95 + dx, 1.77, 9.15 + dz, 0.8));
  glows.push(pool(-4.95, 9.15, 1.1, AMBER, 0.8));

  // Arrival, either side of the lift: floor candelabras at the doors, a pumpkin pile by each
  // plant, the monster and a skeleton waiting in the west bay.
  for (const s of [-1, 1]) {
    add({ model: "floor_candelabra", x: 2.05 * s, z: -5.3, yaw: 0, collide: 0.3 });
    for (const [dx, dz] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2], [0, 0]] as const) glows.push(...flame(2.05 * s + dx, 1.77, -5.3 + dz, 0.8));
    glows.push(pool(2.05 * s, -5.3, 1.1, AMBER, 0.8));
  }
  add({ model: "hay_bale", x: 4.85, z: -4.85, yaw: 0.25, collide: 0.55 });
  add({ model: "jack_lantern_glow", x: 4.75, z: -4.75, y: 0.46, yaw: facing(4.75, -4.75, 0, -2) });
  glows.push(...lanternGlow(4.75, 0.46, -4.75, 0.34));
  add({ model: "pumpkin_orange", x: 5.45, z: -4.35, yaw: 0.8, collide: 0.18 });
  add({ model: "pumpkin_heirloom", x: 4.3, z: -4.3, yaw: 2.4, collide: 0.18 });
  add({ model: "frankenstein", x: -6.3, z: -4.85, yaw: facing(-6.3, -4.85, -1.5, -2.5), collide: 0.38 });
  add({ model: "skeleton", x: -4.75, z: -5.0, yaw: facing(-4.75, -5.0, -1, -3), collide: 0.3 });

  // A small graveyard in the west bay round the monster: a cross, headstones, a tomb with a skull
  // on it, a row of old tombstones with candles, candles in the grass of the fog.
  const toRoom = (x: number, z: number) => facing(x, z, -2, -2.5);
  add({ model: "grave_cross", x: -8.35, z: -4.15, yaw: toRoom(-8.35, -4.15), collide: 0.32 });
  add({ model: "grave_headstone", x: -7.35, z: -5.8, yaw: toRoom(-7.35, -5.8) + 0.15, collide: 0.3 });
  add({ model: "grave_headstone", x: -9.05, z: -5.25, yaw: toRoom(-9.05, -5.25) - 0.2, scale: 0.82, collide: 0.28 });
  add({ model: "grave_block", x: -8.95, z: -3.6, yaw: 0.4, collide: 0.28 });
  add({ model: "grave_tomb", x: -7.95, z: -2.95, yaw: Math.PI / 2, collide: 0.55 });
  add({ model: "skull", x: -7.75, z: -2.95, y: 0.5, yaw: toRoom(-7.75, -2.95) });
  glows.push(...flame(-8.2, 0.62, -2.95, 0.6));
  add({ model: "tombstones", x: -5.4, z: -6.45, yaw: facing(-5.4, -6.45, -4, -2), collide: 0.5 });
  for (const [dx, h] of [[-0.62, 0.42], [-0.2, 0.3], [0.25, 0.36], [0.66, 0.4]] as const) glows.push(...flame(-5.4 + dx, h, -6.4, 0.65));
  for (const [x, z] of [[-8.7, -4.75], [-7.0, -4.15], [-7.9, -5.5]] as const) glows.push(...flame(x, 0.16, z, 0.7), pool(x, z, 0.55, AMBER, 0.5));

  // Skulls on the desk and the shelves, potions at the bar, spiders on the Core and the bookcases.
  add({ model: "skull", x: -1.62, z: 6.1, y: 0.78, yaw: Math.PI + 0.35, scale: 0.75 });
  add({ model: "skull", x: 2.65, z: 9.6, y: 1.8, yaw: Math.PI - 0.3, scale: 0.9 });
  add({ model: "skull", x: 4.23, z: -8.05, y: 1.8, yaw: -Math.PI / 2 + 0.25, scale: 0.85 });
  add({ model: "potions", x: 6.58, z: 6.45, y: 0.9, yaw: -Math.PI / 2 });
  add({ model: "potions", x: -4.23, z: -8.55, y: 1.8, yaw: Math.PI / 2, scale: 0.7 });
  add({ model: "spider", x: 3.75, z: -5.6, y: 2.75, yaw: 0, roll: 0.5, scale: 2.6 });
  add({ model: "spider", x: -2.1, z: 9.6, y: 1.81, pitch: -Math.PI / 2, yaw: Math.PI - 0.8, scale: 0.8 });
  add({ model: "spider", x: -4.23, z: -7.7, y: 1.81, pitch: -Math.PI / 2, yaw: 1.2, scale: 0.7 });
  add({ model: "jack_lantern", x: -5.55, z: -4.25, yaw: facing(-5.55, -4.25, -1, -2), collide: 0.22 });
  glows.push(...lanternGlow(-5.55, 0, -4.25, 0.4));

  // The ghost drifts over the lounge.
  add({ model: "ghost", x: -5.0, z: 2.7, y: 2.1, yaw: Math.PI / 2 + 0.5, float: true });
  glows.push({ x: -5.0, y: 2.5, z: 2.7, w: 1.6, color: "#cfd8ff", strength: 0.18, mode: "swell" });

  // Tables and shelves: candles, a candelabra on the CEO's desk, brass candles down the meeting
  // table, small pumpkins, crows on the bookcases.
  add({ model: "candelabra", x: -1.22, z: 5.92, y: 0.78, yaw: Math.PI });
  for (const dx of [-0.11, 0, 0.11]) glows.push(...flame(-1.22 + dx, 0.78 + 0.52 + (dx === 0 ? 0.02 : -0.04), 5.92, 0.7));
  add({ model: "candles", x: 0.32, z: 9.5, y: 0.62, yaw: Math.PI });
  for (const [dx, dy] of [[-0.06, 0.24], [0.04, 0.2], [0.1, 0.16]] as const) glows.push(...flame(0.32 + dx, 0.62 + dy, 9.47, 0.6));
  add({ model: "pumpkin_pale", x: -0.12, z: 9.48, y: 0.62, scale: 0.6 });
  add({ model: "brass_candles", x: 7.45, z: 1.1, y: 0.75, yaw: Math.PI / 2 });
  for (const dz of [-0.33, -0.08, 0, 0.08, 0.3]) glows.push(...flame(7.45, 0.75 + (Math.abs(dz) > 0.2 ? 0.22 : 0.56), 1.1 + dz, 0.6));
  glows.push(pool(7.45, 1.1, 0.9, AMBER, 0.6, 0.76));
  add({ model: "candles", x: 0.38, z: 1.4, y: 0.45, yaw: 0.4 });
  for (const [dx, dy] of [[-0.06, 0.24], [0.04, 0.2], [0.1, 0.16]] as const) glows.push(...flame(0.38 + dx, 0.45 + dy, 1.4, 0.6));
  add({ model: "pumpkin_orange", x: -0.38, z: 1.38, y: 0.45, scale: 0.55, yaw: 1.0 });
  add({ model: "jack_lantern", x: 6.85, z: -3.4, y: 0.62, yaw: Math.PI, scale: 0.7 });
  glows.push(...lanternGlow(6.85, 0.62, -3.4, 0.28));
  add({ model: "pumpkin_heirloom", x: 6.25, z: 8.95, yaw: 0.7, collide: 0.18 });
  add({ model: "crow", x: -2.55, z: 9.6, y: 1.8, yaw: Math.PI - 0.4 });
  add({ model: "crow", x: 2.05, z: 9.62, y: 1.8, yaw: Math.PI + 0.5, scale: 0.9 });
  add({ model: "crow", x: 4.23, z: -8.4, y: 1.8, yaw: -Math.PI / 2 + 0.3 });
  add({ model: "pumpkin_pale", x: -4.23, z: -8.2, y: 1.8, scale: 0.8 });
  add({ model: "pumpkin_orange", x: -4.23, z: -7.75, y: 1.8, scale: 0.6, yaw: 2 });
  add({ model: "lantern", x: -2.85, z: 9.55, y: 1.8, yaw: Math.PI });
  glows.push(...flame(-2.85, 1.94, 9.55, 0.7));

  // Wreaths of autumn leaves: on the meeting room's glass and over the plants by the lift.
  add({ model: "autumn_wreath", x: 4.98, z: 0.15, y: 1.25, yaw: -Math.PI / 2 });
  for (const s of [-1, 1]) add({ model: "autumn_wreath", x: 3.25 * s, z: -5.68, y: 2.3, yaw: 0, scale: 1.1 });

  // Cobwebs in the corners of the glass, hanging from the ceiling.
  const webs: [SeasonModel, number, number][] = [
    ["cobweb_a", -6.0, 9.85],
    ["cobweb_b", 6.0, 9.85],
    ["cobweb_c", -9.85, 6.0],
    ["cobweb_a", 9.85, 6.0],
    ["cobweb_b", -9.85, -6.0],
    ["cobweb_c", 9.85, -6.0],
  ];
  for (const [model, x, z] of webs) add({ model, x, z, y: CEO_CLEAR - 0.92, yaw: facing(x, z, 0, 0) });

  // Bats: a flock rising across the big window over the desk, another up the west glass.
  const bats: Bat[] = [
    ...flock(40, [-5.8, 1.95], [5.6, 3.3], 0.9, 11, (u, v) => ({ x: u, y: v, z: GLASS - 0.02, yaw: Math.PI })).map((b) => ({ ...b, span: b.span * 1.45 })),
    ...flock(18, [2.4, 1.6], [5.6, 3.25], 0.7, 23, (u, v) => ({ x: -GLASS + 0.02, y: v, z: u, yaw: Math.PI / 2 })).map((b) => ({ ...b, span: b.span * 1.3 })),
  ];

  // Hung from the ceiling on chains: gothic lantern chandeliers over the sitting group, the
  // lounge and the meeting table, and iron lanterns at different drops along the glass.
  const hungChains: Thread[] = [];
  for (const [x, z, drop] of [[0, 1.4, 0.55], [-6.4, 0, 0.5], [7.45, 1.1, 0.6]] as const) {
    const y = CEO_CLEAR - drop - 0.95;
    add({ model: "lantern_chandelier", x, z, y, yaw: 0.3 });
    hungChains.push({ x, z, y0: y + 0.93, y1: CEO_CLEAR, chain: true });
    glows.push(...flame(x, y + 0.42, z, 1.3), { x, y: y + 0.45, z, w: 1.6, color: "#ff9a3c", strength: 0.6, mode: "flicker" });
    glows.push(pool(x, z, 1.4, AMBER, 0.5, x === 7.45 ? 0.76 : x === 0 ? 0.46 : 0.46));
  }
  const rl = rng(5);
  const lanterns: [number, number][] = [
    [-5.2, 9.55], [-3.9, 9.6], [3.9, 9.6], [5.2, 9.55], [-9.55, 4.7], [-9.55, 3.3], [-9.55, -3.3], [-9.55, -4.7],
    [9.55, 5.3], [-7.6, 7.6], [7.6, 7.6], [-7.9, -6.9], [7.9, -6.9],
  ];
  for (const [x, z] of lanterns) {
    const y = 2.15 + rl() * 0.55;
    add({ model: "lantern", x, z, y, yaw: rl() * Math.PI, scale: 1.15 });
    hungChains.push({ x, z, y0: y + 0.46, y1: CEO_CLEAR, chain: true });
    glows.push(...flame(x, y + 0.17, z, 0.9));
  }

  // Candles stand in clusters along the foot of the glass and on the sills.
  const candles: Candle[] = [];
  const rc = rng(77);
  // The tall pillar candles that once floated now stand where candles belong: on every table,
  // the credenzas, the bookcase tops and the coffee bar, in groups of a few heights.
  const surfaces: [number, number, number, number, number][] = [
    // x, z, surface height, count, spread (metres)
    [0, 1.7, 0.45, 3, 0.28], // the sitting group's coffee table, beside the pumpkin
    [-6.4, -0.25, 0.45, 4, 0.36], // the lounge coffee table
    [-7.85, -1.95, 0.55, 2, 0.12],
    [-7.85, 1.55, 0.55, 2, 0.12], // the lounge side tables, by the plant pots
    [7.45, 0.1, 0.75, 3, 0.18],
    [7.45, 2.1, 0.75, 3, 0.18], // both ends of the meeting table
    [7.25, -3.4, 0.62, 3, 0.2], // the credenza by the meeting room
    [-0.95, 9.5, 0.62, 2, 0.16], // the credenza behind the desk
    [6.6, 5.95, 0.9, 2, 0.14],
    [6.6, 6.95, 0.9, 2, 0.14], // the coffee bar
    [-2.3, 9.62, 1.8, 3, 0.42],
    [2.3, 9.62, 1.8, 3, 0.42], // the bookcase tops behind the desk
    [-4.23, -9.1, 1.8, 2, 0.3],
    [4.23, -9.1, 1.8, 2, 0.3],
    [-4.23, -7.4, 1.8, 2, 0.3],
    [4.23, -7.4, 1.8, 2, 0.3], // the library bookcases
    [-5.8, 6.1, 0.55, 2, 0.12], // the reading nook's side table
    [-6.3, 7.0, 0, 3, 0.5], // among the pumpkin patch
    [-7.4, -7.9, 0.55, 1, 0],
    [7.4, -7.9, 0.55, 1, 0], // the library side tables
  ];
  for (const [cx, cz, y, n, spread] of surfaces) {
    for (let i = 0; i < n; i++) {
      const along = n === 1 ? 0 : (i / (n - 1) - 0.5) * spread;
      const x = cx + (Math.abs(cx) > 4 && Math.abs(cz) > 6.5 && y > 1 ? 0 : along);
      const z = cz + (Math.abs(cx) > 4 && Math.abs(cz) > 6.5 && y > 1 ? along : (rc() - 0.5) * 0.08);
      const h = 0.1 + rc() * 0.22;
      candles.push({ x, y, z, h });
      glows.push(...flame(x, y + h + 0.035, z, 0.75));
    }
    glows.push(pool(cx, cz, 0.55, AMBER, 0.45, y + 0.006));
  }
  const clusters: [number, number][] = [[-4.6, 9.7], [-1.35, 9.85], [1.35, 9.85], [4.4, 9.75], [-9.75, 2.4], [-9.75, -2.4], [-9.7, 5.4], [9.7, 5.6], [-8.9, 6.95], [-6.8, -8.9], [6.8, -8.9]];
  for (const [cx, cz] of clusters) {
    for (let i = 0; i < 5; i++) {
      const x = cx + (rc() - 0.5) * 0.5;
      const z = cz + (rc() - 0.5) * 0.3;
      const h = 0.12 + rc() * 0.32;
      candles.push({ x, y: 0, z, h });
      glows.push(...flame(x, h + 0.035, z, 0.75));
    }
    glows.push(pool(cx, cz, 0.8, AMBER, 0.6));
  }

  // The walk from the lift to the desk lined with jack-o'-lanterns, lit, one every stride.
  const pathModels: SeasonModel[] = ["jack_lantern", "jack_lantern_glow", "pumpkin_heirloom", "jack_lantern_glow", "jack_lantern"];
  for (let i = 0; i < 5; i++) {
    for (const sx of [-1, 1]) {
      const x = 1.45 * sx + (i % 2 ? 0.08 : -0.06) * sx;
      const z = -4.55 + i * 0.95;
      const model = pathModels[(i + (sx > 0 ? 2 : 0)) % pathModels.length];
      add({ model, x, z, yaw: facing(x, z, 0, z) + (i % 2 ? 0.3 : -0.25), scale: 0.78, collide: 0.18 });
      if (model !== "pumpkin_heirloom") glows.push(...lanternGlow(x, 0, z, 0.3));
      if (i % 2 === 0) {
        add({ model: "candles", x: x + 0.32 * sx, z: z + 0.25, yaw: i, scale: 0.75 });
        glows.push(...flame(x + 0.32 * sx - 0.04, 0.18, z + 0.25, 0.55), ...flame(x + 0.32 * sx + 0.05, 0.15, z + 0.25, 0.5));
      }
    }
  }

  // More ghosts drift about the room.
  add({ model: "ghost", x: 3.1, z: 4.6, y: 2.05, yaw: -2.4, scale: 0.8, float: true });
  add({ model: "ghost", x: -3.4, z: 5.6, y: 2.3, yaw: 2.6, scale: 0.7, float: true });
  glows.push({ x: 3.1, y: 2.4, z: 4.6, w: 1.3, color: "#cfd8ff", strength: 0.15, mode: "swell" }, { x: -3.4, y: 2.6, z: 5.6, w: 1.2, color: "#cfd8ff", strength: 0.15, mode: "swell" });

  // Cobwebs on the bookcases and at the Core's corners by the lift.
  for (const sx of [-1, 1]) {
    add({ model: "cobweb_b", x: 2.92 * sx, z: 9.45, y: 1.3, yaw: Math.PI, scale: 0.55 });
    add({ model: "cobweb_c", x: 4.05 * sx, z: -9.4, y: 1.25, yaw: -sx * Math.PI / 2, scale: 0.55 });
    add({ model: "cobweb_a", x: 3.95 * sx, z: -5.62, y: 2.55, yaw: 0, scale: 0.6 });
  }

  // Purple light washing up the Core either side of the lift, and its side faces.
  for (const sx of [-1, 1]) glows.push(wash(3.25 * sx, -5.64, 0, PURPLE, 1.5, 3.3, 0.55), wash(4.02 * sx, -8.25, sx * Math.PI / 2, ORANGE, 2.6, 3.3, 0.35));

  // Paper bats hung from the ceiling on threads over the lounge and the sitting group.
  const rb = rng(41);
  const hung: Bat[] = scatter(26, 53, 2.35, 3.15).map(([x, y, z]) => ({ x, y, z, yaw: rb() * Math.PI * 2, roll: (rb() - 0.5) * 0.5, span: 0.32 + rb() * 0.22 }));
  const threads: Thread[] = [...hung.map((b) => ({ x: b.x, z: b.z, y0: b.y + 0.04, y1: CEO_CLEAR })), ...hungChains];

  // String lights: orange and purple swags along the window heads.
  const colors = [ORANGE, PURPLE, ORANGE, AMBER];
  const y = CEO_CLEAR - 0.24;
  const strands = [
    ...swags([-6.0, 9.98], [6.0, 9.98], y, 6, 0.24, 10, colors, { halo: 0.2, strength: 1.4 }),
    ...swags([-6.08, 9.98], [-9.98, 6.08], y, 2, 0.22, 10, colors, { halo: 0.2, strength: 1.4 }),
    ...swags([6.08, 9.98], [9.98, 6.08], y, 2, 0.22, 10, colors, { halo: 0.2, strength: 1.4 }),
    ...swags([-9.98, 5.9], [-9.98, -5.9], y, 5, 0.24, 10, colors, { halo: 0.2, strength: 1.4 }),
    ...swags([9.98, 5.9], [9.98, -5.9], y, 5, 0.24, 10, colors, { halo: 0.2, strength: 1.4 }),
    // A canopy from the middle of the ceiling out to the glass.
    ...canopy([0, CEO_CLEAR - 0.1, 1.4], ring(14, 9.4), CEO_CLEAR - 0.22, 0.45, 22, [ORANGE, PURPLE, AMBER], { halo: 0.16, strength: 1.25 }),
  ];

  return {
    props,
    strands,
    glows,
    bats: [...bats, ...hung],
    tree: null,
    snow: null,
    candles,
    threads,
    drifts: [],
    indoorSnow: null,
    fog: "#9a88bf",
    mood: 0.5,
    exposure: 0.48,
    fixtures: "#4a2a16",
    dusk: { top: "#120a22", bottom: "#4a2418", alphaTop: 0.84, alphaBottom: 0.5 },
  };
}

// --- Christmas --------------------------------------------------------------------------------

const WARM = "#ffd9a0";
const GOLD = "#ffc75a";

function christmas(): CeoDecor {
  const props: PropPlace[] = [];
  const glows: Glow[] = [];
  const add = (p: PropPlace) => props.push(p);
  const room = (x: number, z: number) => facing(x, z, -1, 1);

  // The tree, in the front-left window corner: seen from the lift across the room, the sky
  // behind it. Baubles and lights on its cone, the star on top, presents at its foot.
  const tree = { x: -6.35, z: 8.05 };
  add({ model: "fir", x: tree.x, z: tree.z, yaw: 0.7, collide: 0.85 });
  const cone: TreeCone = { x: tree.x, z: tree.z, y0: 0.45, y1: 2.68, r0: 0.86 };
  add({ model: "star", x: tree.x, z: tree.z, y: 2.7, yaw: room(tree.x, tree.z) });
  glows.push({ x: tree.x, y: 2.88, z: tree.z, w: 1.1, color: "#ffd27a", strength: 0.9, mode: "swell" });
  glows.push(pool(tree.x, tree.z, 1.7, "#ffcf87", 0.8));
  const lights = spiral(tree.x, tree.z, 0.5, 2.62, 0.84, 0.08, 6.5, 190);
  glows.push(...lights.map(([x, y, z], i) => ({ x, y, z, w: 0.12, color: i % 7 === 0 ? GOLD : WARM, strength: 1.4, mode: "twinkle" as const })));
  add({ model: "gifts_elegant", x: -5.6, z: 7.35, yaw: room(-5.6, 7.35), collide: 0.45 });
  add({ model: "gifts_red", x: -7.05, z: 7.25, yaw: room(-7.05, 7.25) + 0.4, collide: 0.42 });
  add({ model: "gifts_gold", x: -5.35, z: 8.6, yaw: 0.9, collide: 0.36 });
  add({ model: "lantern", x: -4.95, z: 9.25, yaw: room(-4.95, 9.25), scale: 1.2, collide: 0.15 });
  glows.push(...flame(-4.95, 0.24, 9.25, 0.9), pool(-4.95, 9.25, 0.8, WARM, 0.7));
  add({ model: "santa", x: -4.55, z: 7.6, yaw: facing(-4.55, 7.6, 0, 0), collide: 0.45 });

  // Snowy trees: a pair framing the lift doors, a grove in each bay beside the Core.
  for (const s of [-1, 1]) add({ model: "snowy_tree", x: 4.75 * s, z: -4.85, yaw: s, collide: 0.55 });
  add({ model: "snowy_tree", x: -7.5, z: -4.2, yaw: 2.2, scale: 1.18, collide: 0.62 });
  add({ model: "fir_dusted_b", x: -8.6, z: -2.95, yaw: 0.6, collide: 0.5 });
  add({ model: "fir_dusted_d", x: -6.55, z: -5.3, yaw: 1.6, collide: 0.38 });
  add({ model: "snowy_tree", x: 8.15, z: -4.55, yaw: 4.1, scale: 1.08, collide: 0.6 });
  add({ model: "fir_dusted_c", x: 8.85, z: -3.0, yaw: 2.9, collide: 0.45 });
  add({ model: "fir_dusted_d", x: 7.1, z: -5.35, yaw: 0.2, collide: 0.36 });
  // Warm glints in the groves.
  for (const [x, z] of [[-7.5, -4.2], [8.15, -4.55], [-4.75, -4.85], [4.75, -4.85]] as const) glows.push(pool(x, z, 1.2, "#dfe8ff", 0.35));
  for (const [x, z] of [[-6.9, -3.7], [7.55, -4.0]] as const) {
    add({ model: "lantern", x, z, yaw: facing(x, z, 0, -2), collide: 0.14 });
    glows.push(...flame(x, 0.2, z, 0.8), pool(x, z, 0.7, WARM, 0.7));
  }

  // The nutcrackers stand guard at the lift doors.
  for (const s of [-1, 1]) add({ model: "nutcracker", x: 2.05 * s, z: -5.25, yaw: 0, collide: 0.25 });

  // Wreaths over the plants by the lift and on the meeting room's glass.
  for (const s of [-1, 1]) add({ model: "wreath", x: 3.25 * s, z: -5.68, y: 2.2, yaw: 0 });
  add({ model: "wreath", x: 4.98, z: 0.15, y: 1.2, yaw: -Math.PI / 2, scale: 0.9 });

  // The snowman in the east grove.
  add({ model: "snowman", x: 6.25, z: -5.95, yaw: facing(6.25, -5.95, 2, -3), collide: 0.35 });

  // Tables: the snow globe on the desk, the gingerbread house on the bar, baubles in the lounge,
  // presents and candy canes on the coffee table, candles down the meeting table.
  add({ model: "snow_globe", x: 0.18, z: 5.88, y: 0.78, yaw: Math.PI });
  add({ model: "gingerbread", x: 6.6, z: 6.45, y: 0.9, yaw: -Math.PI / 2 });
  add({ model: "baubles", x: -6.4, z: 0.45, y: 0.45, yaw: 0.4 });
  add({ model: "gifts_gold", x: 0.36, z: 1.4, y: 0.45, yaw: 0.5, scale: 0.32 });
  add({ model: "candy_cane", x: -0.36, z: 1.32, y: 0.465, yaw: 0.9, roll: Math.PI / 2 });
  add({ model: "candy_cane", x: -0.26, z: 1.5, y: 0.465, yaw: 2.3, roll: Math.PI / 2 });
  add({ model: "brass_candles", x: 7.45, z: 0.35, y: 0.75, yaw: Math.PI / 2, scale: 0.6 });
  glows.push(...flame(7.45, 1.1, 0.35, 0.6), ...flame(7.45, 0.95, 0.15, 0.5), ...flame(7.45, 0.95, 0.55, 0.5));
  add({ model: "candles", x: 0.32, z: 9.5, y: 0.62, yaw: Math.PI });
  for (const [dx, dy] of [[-0.06, 0.24], [0.04, 0.2], [0.1, 0.16]] as const) glows.push(...flame(0.32 + dx, 0.62 + dy, 9.47, 0.6));

  // Gold stars hung from the ceiling on fine threads, each with a soft glint.
  const threads: Thread[] = [];
  const rs = rng(9);
  for (const [x, y, z] of scatter(22, 31, 2.35, 3.05)) {
    const scale = 0.55 + rs() * 0.55;
    add({ model: "star", x, z, y, yaw: rs() * Math.PI * 2, scale });
    threads.push({ x, z, y0: y + 0.36 * scale * 0.95, y1: CEO_CLEAR });
    glows.push({ x, y: y + 0.17 * scale, z, w: 0.75 * scale, color: "#ffd27a", strength: 0.55, mode: "twinkle" });
  }

  // More of the forest: snowy trees along the west glass, in the back corners and by the east glass.
  add({ model: "snowy_tree", x: -9.3, z: 2.0, yaw: 1.1, scale: 0.95, collide: 0.5 });
  add({ model: "fir_dusted_c", x: -9.3, z: 5.75, yaw: 2.2, collide: 0.45 });

  // The fireplace on the west glass beside the lounge: its fire, the stockings hung on the
  // mantel, poinsettias and candles on top, a wreath over it, poinsettias either side.
  const fx = -10.0;
  const fz = 3.9;
  add({ model: "fireplace", x: fx, z: fz, yaw: Math.PI / 2, collide: 0.65 });
  glows.push(
    { x: fx + 0.28, y: 0.32, z: fz, w: 0.95, h: 0.7, color: "#ff8a2a", strength: 1.5, mode: "flicker" },
    { x: fx + 0.3, y: 0.22, z: fz, w: 0.35, h: 0.3, color: "#ffd08a", strength: 2.2, mode: "flicker" },
    pool(fx + 1.25, fz, 1.5, "#ff8a2a", 0.9),
    wash(fx + 0.05, fz, Math.PI / 2, "#ff9a4a", 2.2, 3.2, 0.3),
  );
  add({ model: "stockings", x: fx + 0.6, z: fz, y: 0.68, yaw: Math.PI / 2, scale: 0.85 });
  for (const dz of [-0.72, 0.72]) add({ model: "poinsettia", x: fx + 0.3, z: fz + dz, y: 1.12, yaw: dz });
  add({ model: "candles", x: fx + 0.3, z: fz, y: 1.12, yaw: 1, scale: 0.85 });
  for (const [dz, h] of [[-0.05, 0.2], [0.04, 0.17], [0.09, 0.13]] as const) glows.push(...flame(fx + 0.3, 1.12 + h, fz + dz, 0.6));
  add({ model: "wreath", x: fx + 0.06, z: fz, y: 1.55, yaw: Math.PI / 2, scale: 1.05 });
  for (const dz of [-1.25, 1.25]) add({ model: "poinsettia", x: fx + 0.45, z: fz + dz, yaw: dz, scale: 1.7, collide: 0.2 });

  // Santa's sleigh, loaded with presents, in the east window corner; two carved reindeer in the
  // west grove; poinsettias round the room.
  add({ model: "sleigh", x: 5.0, z: 8.85, yaw: -Math.PI / 2, collide: 0.95 });
  glows.push(pool(5.0, 8.85, 1.6, "#ffcf87", 0.45));
  add({ model: "reindeer", x: -6.0, z: -4.45, yaw: facing(-6.0, -4.45, -1, -2.5), collide: 0.35 });
  add({ model: "reindeer", x: -8.35, z: -5.25, yaw: facing(-8.35, -5.25, -2, -1.5), scale: 0.92, collide: 0.32 });
  for (const sx of [-1, 1]) add({ model: "poinsettia", x: 2.55 * sx, z: -5.45, yaw: sx, scale: 1.5, collide: 0.18 });
  add({ model: "poinsettia", x: 7.25, z: -3.4, y: 0.62, yaw: 0.4 });
  add({ model: "poinsettia", x: 7.45, z: 1.1, y: 0.75, yaw: 0.9 });
  add({ model: "poinsettia", x: -6.4, z: -0.35, y: 0.45, yaw: 2.1 });
  add({ model: "snowy_tree", x: -8.35, z: -6.05, yaw: 3.0, scale: 1.12, collide: 0.6 });
  add({ model: "snowy_tree", x: 8.35, z: -6.05, yaw: 0.4, scale: 1.0, collide: 0.55 });
  add({ model: "snowy_tree", x: 9.2, z: 4.95, yaw: 2.0, scale: 0.98, collide: 0.52 });
  add({ model: "fir_dusted_d", x: 8.55, z: 6.25, yaw: 1.3, collide: 0.32 });

  // Snow lying on the floor: a skirt round the tree, drifts in the groves and under every tree,
  // and piles here and there, banked against the glass.
  const drifts: Drift[] = [{ x: tree.x, z: tree.z, rx: 1.35, rz: 1.15, h: 0.2, yaw: 0.7 }];
  const rd = rng(61);
  for (const p of props) {
    if (!/snowy_tree|fir_dusted|snowman|nutcracker/.test(p.model)) continue;
    const big = p.model === "snowy_tree" ? 1 : 0.75;
    drifts.push({ x: p.x + (rd() - 0.5) * 0.2, z: p.z + (rd() - 0.5) * 0.2, rx: (0.75 + rd() * 0.35) * big * (p.scale ?? 1), rz: (0.6 + rd() * 0.3) * big * (p.scale ?? 1), h: 0.18 + rd() * 0.12, yaw: rd() * Math.PI });
  }
  const piles: [number, number, number][] = [
    [-7.9, -3.55, 0.7], [-6.0, -4.55, 0.45], [7.6, -3.7, 0.6], [6.4, -4.95, 0.4],
    [-9.45, 1.15, 0.55], [-9.5, -1.4, 0.5], [9.45, 6.05, 0.5], [-5.0, 9.65, 0.55],
    [5.75, 9.6, 0.5], [-2.0, -5.85, 0.35], [2.0, -5.85, 0.35], [-4.1, 8.75, 0.45],
  ];
  for (const [x, z, r] of piles) drifts.push({ x, z, rx: r * (1 + rd() * 0.4), rz: r * (0.7 + rd() * 0.3), h: 0.16 + rd() * 0.14, yaw: rd() * Math.PI });
  // Glitter on the snow.
  for (const d of drifts) for (let i = 0; i < 4; i++) {
    const a = rd() * Math.PI * 2;
    const t = rd() * 0.8;
    glows.push({ x: d.x + Math.cos(a) * d.rx * t, y: d.h * (1 - t * t) + 0.01, z: d.z + Math.sin(a) * d.rz * t, w: 0.05, color: "#ffffff", strength: 1.6, mode: "twinkle" });
  }

  // Warm light washing up the Core either side of the lift.
  for (const sx of [-1, 1]) glows.push(wash(3.25 * sx, -5.64, 0, "#ffb36b", 1.5, 3.3, 0.4), wash(4.02 * sx, -8.25, sx * Math.PI / 2, "#ff8a6b", 2.6, 3.3, 0.22));

  // Lights: a curtain of fairy lights down the big window, warm swags round the other faces.
  const yTop = CEO_CLEAR - 0.14;
  const strands = [
    ...curtain([-5.85, 9.98], [5.85, 9.98], yTop, 1.95, 34, 0.11, [WARM, WARM, WARM, GOLD], { halo: 0.15, strength: 1.3 }),
    ...swags([-6.08, 9.98], [-9.98, 6.08], CEO_CLEAR - 0.24, 2, 0.22, 12, [WARM, GOLD], { halo: 0.18, strength: 1.4, twinkle: true }),
    ...swags([6.08, 9.98], [9.98, 6.08], CEO_CLEAR - 0.24, 2, 0.22, 12, [WARM, GOLD], { halo: 0.18, strength: 1.4, twinkle: true }),
    ...swags([-9.98, 5.9], [-9.98, -5.9], CEO_CLEAR - 0.24, 5, 0.24, 12, [WARM, GOLD], { halo: 0.18, strength: 1.4, twinkle: true }),
    ...swags([9.98, 5.9], [9.98, -5.9], CEO_CLEAR - 0.24, 5, 0.24, 12, [WARM, GOLD], { halo: 0.18, strength: 1.4, twinkle: true }),
    ...canopy([0, CEO_CLEAR - 0.1, 1.4], ring(16, 9.4), CEO_CLEAR - 0.22, 0.42, 24, [WARM, WARM, GOLD], { halo: 0.15, strength: 1.3 }),
  ];

  return {
    props,
    strands,
    glows,
    bats: [],
    tree: { cone, baubles: 88, colors: ["#9e1b22", "#d4a640", "#efe3c8", "#9e1b22", "#c7ccd1", "#1f5a3a"], lights, lightColors: lights.map((_, i) => (i % 7 === 0 ? GOLD : WARM)) },
    snow: { r0: 10.7, r1: 17, height: CEO_CLEAR + 5, count: 2600 },
    candles: [],
    threads,
    drifts,
    indoorSnow: { r0: 0, r1: 9.4, height: CEO_CLEAR, count: 1100, speed: 0.32, size: 0.45 },
    fog: null,
    mood: 0.62,
    exposure: 0.64,
    fixtures: "#a3805a",
    dusk: { top: "#0c1730", bottom: "#56688c", alphaTop: 0.66, alphaBottom: 0.3, frost: 0.85 },
  };
}

const cache = new Map<Season, CeoDecor>();

/** The CEO office's decor for a season, built once. */
export function ceoDecor(season: Season): CeoDecor {
  let d = cache.get(season);
  if (!d) {
    d = season === "halloween" ? halloween() : christmas();
    cache.set(season, d);
  }
  return d;
}

/** The floor colliders of a season's decor: circles in HQ-local metres. */
export const decorColliders = (d: CeoDecor) => d.props.filter((p) => p.collide).map((p) => ({ x: p.x, z: p.z, r: p.collide! }));
