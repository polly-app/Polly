// The phone's bowling lane: the lane seen from behind the bowler in perspective (as on TV), drawn on
// a 2D canvas. Lane frame as the shared roll's: x across (+ right), y down the lane from the foul
// line, metres. What never moves (the alley, boards with their grain, gutters, arrows, the masking
// unit, the light) is drawn once into a background for the canvas size; each frame then draws only
// the pins and the ball, with their reflections in the oiled wood. Bowling.tsx owns the canvas and
// the clock.

import { brand } from "../shared/brand";
import { LANE, PIN_SPOTS } from "../shared/net/games/bowling/lane";

/** The camera stands this far behind the foul line. */
const BACK = 12;
/**
 * The pin deck is drawn deeper than it is (from `DECK_FROM` on, `DECK_STRETCH` times), so the rack
 * reads as a triangle on a phone instead of a row of pins. Everything (lane, pins, ball) goes
 * through the same stretch, so what touches stays touching.
 */
const DECK_FROM = LANE.length - 1.2;
const DECK_STRETCH = 2.4;
const stretch = (y: number) => (y <= DECK_FROM ? y : DECK_FROM + (y - DECK_FROM) * DECK_STRETCH);
/** Nearest and farthest lane y on screen. */
export const NEAR_Y = -0.75;
const FAR_Y = LANE.length + 1.25;
const PIT_Y = LANE.length + 1.0;
/** Where the ball waits on the approach. */
export const BALL_Y = -0.45;
const HALF = LANE.width / 2;
const OUTER = HALF + LANE.gutter;
const BOARDS = 39;

export type View = { w: number; h: number; top: number; bottom: number; hf: number; hy: number; k: number; bg: HTMLCanvasElement | null };

/** The projection for a canvas of w x h (CSS pixels), with room kept at the top and bottom. */
export function viewFor(w: number, h: number, top = 64, bottom = 64): View {
  const a = 1 / (NEAR_Y + BACK);
  const b = 1 / (stretch(FAR_Y) + BACK);
  const hf = (h - bottom - top) / (a - b);
  const hy = top - hf * b;
  // The lane and its gutters fill 84% of the width at the near end.
  const k = ((0.84 * w) / (2 * OUTER)) * (NEAR_Y + BACK);
  return { w, h, top, bottom, hf, hy, k, bg: null };
}

/** A lane point on screen. */
export function project(v: View, x: number, y: number): [number, number] {
  const z = stretch(y) + BACK;
  return [v.w / 2 + (x * v.k) / z, v.hy + v.hf / z];
}

/** Metres to pixels at a lane y (sizes of things standing there). */
export const scaleAt = (v: View, y: number): number => v.k / (stretch(y) + BACK);

/** The lane y for a screen y (for hit tests), and the lane x for a screen x at that y. */
export function unproject(v: View, sx: number, sy: number): [number, number] {
  const z = v.hf / Math.max(1e-3, sy - v.hy);
  const y = z - BACK;
  return [((sx - v.w / 2) * z) / v.k, y <= DECK_FROM ? y : DECK_FROM + (y - DECK_FROM) / DECK_STRETCH];
}

const C = {
  hall: "#e7e4ee",
  hallLow: "#d6d1e0",
  mask: "#1c1a26",
  maskLow: "#2a2735",
  pit: "#0e0d14",
  gutterDeep: "#24222d",
  gutterMid: "#3b3848",
  capping: "#4b4858",
  maple: [233, 203, 152] as const,
  pine: [222, 186, 128] as const,
  deck: [242, 222, 184] as const,
  arrows: "rgba(96, 58, 22, 0.7)",
  foul: "#b42318",
  pin: "#ffffff",
  pinShade: "#cdc8d8",
  stripe: "#d42020",
};

/** A small, repeatable random in [0, 1) (the same grain every time). */
function rand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function quad(g: CanvasRenderingContext2D, v: View, x0: number, x1: number, y0: number, y1: number) {
  const a = project(v, x0, y0);
  const b = project(v, x1, y0);
  const c = project(v, x1, y1);
  const d = project(v, x0, y1);
  g.beginPath();
  g.moveTo(a[0], a[1]);
  g.lineTo(b[0], b[1]);
  g.lineTo(c[0], c[1]);
  g.lineTo(d[0], d[1]);
  g.closePath();
}

const rgb = (c: readonly [number, number, number], k = 1, a = 1) => `rgba(${Math.round(c[0] * k)}, ${Math.round(c[1] * k)}, ${Math.round(c[2] * k)}, ${a})`;

/** Draws everything that never moves into an offscreen canvas at the screen's density. */
export function buildBackground(v: View, dpr: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.round(v.w * dpr);
  c.height = Math.round(v.h * dpr);
  const g = c.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const r = rand(7);

  // The hall: light, a little darker toward the bottom.
  const hall = g.createLinearGradient(0, 0, 0, v.h);
  hall.addColorStop(0, C.hall);
  hall.addColorStop(1, C.hallLow);
  g.fillStyle = hall;
  g.fillRect(0, 0, v.w, v.h);

  // The masking unit across the far end, with the lane's light strip under it.
  const [, pitTop] = project(v, 0, PIT_Y);
  const [mlx] = project(v, -OUTER * 2.4, PIT_Y);
  const [mrx] = project(v, OUTER * 2.4, PIT_Y);
  // Tall enough that the sign sits above the standing pins' heads.
  const pinTop = project(v, 0, LANE.length + 0.8)[1] - LANE.pinHeight * scaleAt(v, LANE.length + 0.8) * 0.8;
  const maskTop = Math.max(0, pinTop - 30);
  const mg = g.createLinearGradient(0, maskTop, 0, pitTop);
  mg.addColorStop(0, C.mask);
  mg.addColorStop(1, C.maskLow);
  g.fillStyle = mg;
  g.beginPath();
  g.roundRect(mlx, maskTop, mrx - mlx, pitTop - maskTop + 2, [8, 8, 0, 0]);
  g.fill();
  g.fillStyle = "rgba(255, 255, 255, 0.82)";
  g.font = `700 ${Math.max(10, Math.round(Math.min(18, (pinTop - maskTop) * 0.55)))}px -apple-system, "SF Pro Display", system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("POLLY LANES", v.w / 2, maskTop + (pinTop - maskTop) * 0.5);
  g.fillStyle = brand.purple;
  g.fillRect(mlx, pitTop - 3, mrx - mlx, 3);

  // The pit.
  g.fillStyle = C.pit;
  quad(g, v, -OUTER, OUTER, PIT_Y, FAR_Y);
  g.fill();

  // Cappings either side, then the gutters: dark at the edges, lighter down the middle (round).
  for (const s of [-1, 1]) {
    g.fillStyle = C.capping;
    quad(g, v, s * OUTER, s * (OUTER + 0.07), NEAR_Y, PIT_Y);
    g.fill();
    g.fillStyle = C.gutterDeep;
    quad(g, v, s * HALF, s * OUTER, NEAR_Y, PIT_Y);
    g.fill();
    g.fillStyle = C.gutterMid;
    quad(g, v, s * (HALF + LANE.gutter * 0.3), s * (HALF + LANE.gutter * 0.7), NEAR_Y, PIT_Y);
    g.fill();
  }

  // The boards: maple at the heads and on the deck, pine between, each a touch different.
  const board = LANE.width / BOARDS;
  const heads = 4.57;
  const deck = LANE.length - 0.45;
  for (let i = 0; i < BOARDS; i++) {
    const x0 = -HALF + i * board;
    const tone = 0.94 + r() * 0.1;
    for (const [y0, y1, col] of [
      [NEAR_Y, heads, C.maple],
      [heads, deck, C.pine],
      [deck, PIT_Y, C.deck],
    ] as const) {
      g.fillStyle = rgb(col, tone);
      quad(g, v, x0, x0 + board + 0.0005, y0, y1);
      g.fill();
    }
  }
  // The grain: thin darker streaks along the boards.
  for (let n = 0; n < 220; n++) {
    const i = Math.floor(r() * BOARDS);
    const x = -HALF + (i + 0.15 + r() * 0.7) * board;
    const y0 = NEAR_Y + r() * (PIT_Y - NEAR_Y);
    const y1 = Math.min(PIT_Y, y0 + 0.6 + r() * 3.2);
    const a = project(v, x, y0);
    const b = project(v, x + (r() - 0.5) * board * 0.3, y1);
    g.strokeStyle = `rgba(110, 66, 24, ${0.05 + r() * 0.08})`;
    g.lineWidth = Math.max(0.5, scaleAt(v, y0) * 0.004);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
  }
  // Board seams.
  g.strokeStyle = "rgba(96, 60, 22, 0.12)";
  g.lineWidth = 0.6;
  for (let i = 1; i < BOARDS; i++) {
    const x = -HALF + i * board;
    const a = project(v, x, NEAR_Y);
    const b = project(v, x, PIT_Y);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
  }

  // Targeting arrows at 15 ft, dots at 7 ft, the foul line, the approach dots, the pin spots.
  g.fillStyle = C.arrows;
  for (const n of [5, 10, 15, 20, 25, 30, 35]) {
    const x = -HALF + n * board;
    const y = 4.57 + Math.abs(n - 20) * 0.06;
    const tip = project(v, x, y);
    const lft = project(v, x - board * 0.95, y - 0.46);
    const rgt = project(v, x + board * 0.95, y - 0.46);
    g.beginPath();
    g.moveTo(tip[0], tip[1]);
    g.lineTo(lft[0], lft[1]);
    g.lineTo(rgt[0], rgt[1]);
    g.closePath();
    g.fill();
  }
  for (const [n, y] of [
    [3, 2.13],
    [5, 2.13],
    [8, 2.13],
    [11, 2.13],
    [14, 2.13],
    [26, 2.13],
    [29, 2.13],
    [32, 2.13],
    [35, 2.13],
    [37, 2.13],
    [10, -0.3],
    [15, -0.3],
    [20, -0.3],
    [25, -0.3],
    [30, -0.3],
  ] as const) {
    const [x, sy] = project(v, -HALF + n * board, y);
    g.beginPath();
    g.ellipse(x, sy, Math.max(1, scaleAt(v, y) * 0.014), Math.max(0.6, scaleAt(v, y) * 0.007), 0, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = C.foul;
  g.lineWidth = Math.max(1.5, scaleAt(v, 0) * 0.012);
  const f0 = project(v, -HALF, 0);
  const f1 = project(v, HALF, 0);
  g.beginPath();
  g.moveTo(f0[0], f0[1]);
  g.lineTo(f1[0], f1[1]);
  g.stroke();
  g.fillStyle = "rgba(96, 60, 22, 0.35)";
  for (const [x, y] of PIN_SPOTS) {
    const [sx, sy] = project(v, x, y);
    g.beginPath();
    g.ellipse(sx, sy, scaleAt(v, y) * 0.03, scaleAt(v, y) * 0.012, 0, 0, Math.PI * 2);
    g.fill();
  }

  // The gutters' LED edges, in the brand's purple, with a soft glow.
  g.save();
  g.shadowColor = brand.purple;
  g.shadowBlur = 8;
  g.strokeStyle = brand.purple;
  g.lineWidth = 2;
  for (const x of [-OUTER - 0.07, OUTER + 0.07]) {
    const a = project(v, x, NEAR_Y);
    const b = project(v, x, PIT_Y);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
  }
  g.restore();

  // The light: a warm pool on the deck, a sheen of oil down the middle, the corners in shadow.
  const [dx, dy] = project(v, 0, LANE.length);
  const pool = g.createRadialGradient(dx, dy, 2, dx, dy, v.w * 0.55);
  pool.addColorStop(0, "rgba(255, 244, 222, 0.42)");
  pool.addColorStop(1, "rgba(255, 244, 222, 0)");
  g.fillStyle = pool;
  g.fillRect(0, 0, v.w, v.h);
  g.save();
  quad(g, v, -HALF, HALF, NEAR_Y, PIT_Y);
  g.clip();
  const [cx] = project(v, 0, 0);
  const sheen = g.createLinearGradient(cx - v.w * 0.22, 0, cx + v.w * 0.22, 0);
  sheen.addColorStop(0, "rgba(255,255,255,0)");
  sheen.addColorStop(0.5, "rgba(255,255,255,0.16)");
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = sheen;
  g.fillRect(0, 0, v.w, v.h);
  g.restore();
  const vig = g.createRadialGradient(v.w / 2, v.h * 0.55, Math.min(v.w, v.h) * 0.35, v.w / 2, v.h * 0.55, Math.max(v.w, v.h) * 0.78);
  vig.addColorStop(0, "rgba(20, 18, 30, 0)");
  vig.addColorStop(1, "rgba(20, 18, 30, 0.22)");
  g.fillStyle = vig;
  g.fillRect(0, 0, v.w, v.h);
  return c;
}

/** The lane, from the background made for this view (or made now). */
export function paintLane(g: CanvasRenderingContext2D, v: View) {
  if (!v.bg) v.bg = buildBackground(v, Math.min(3, window.devicePixelRatio || 1));
  g.drawImage(v.bg, 0, 0, v.w, v.h);
}

/** The pin's outline, base at the origin, `h` tall and `r` at the belly. */
function pinPath(g: CanvasRenderingContext2D, h: number, r: number) {
  g.beginPath();
  g.moveTo(-r * 0.55, 0);
  g.bezierCurveTo(-r * 1.15, -h * 0.25, -r * 0.95, -h * 0.5, -r * 0.42, -h * 0.66);
  g.bezierCurveTo(-r * 0.3, -h * 0.72, -r * 0.62, -h * 0.92, -r * 0.18, -h);
  g.lineTo(r * 0.18, -h);
  g.bezierCurveTo(r * 0.62, -h * 0.92, r * 0.3, -h * 0.72, r * 0.42, -h * 0.66);
  g.bezierCurveTo(r * 0.95, -h * 0.5, r * 1.15, -h * 0.25, r * 0.55, 0);
  g.closePath();
}

/**
 * One pin at lane (x, y), tipped `tilt` (0 standing, 1 lying) toward lane direction (fx, fy).
 * Standing pins are drawn upright with their reflection in the wood; a falling one leans and spins
 * over on screen and settles flat.
 */
export function paintPin(g: CanvasRenderingContext2D, v: View, x: number, y: number, tilt: number, fx: number, fy: number) {
  const [sx, sy] = project(v, x, y);
  const s = scaleAt(v, y);
  const h = LANE.pinHeight * s * 0.8;
  const r = LANE.pinRadius * s * 1.2;
  const lean = Math.max(-1, Math.min(1, fx * 1.6 + (fx === 0 && fy === 0 ? 0 : fy * 0.15)));
  const ang = tilt * (Math.PI / 2) * (Math.abs(lean) < 0.25 ? (lean < 0 ? -0.35 : 0.35) : lean);
  const squash = 1 - tilt * Math.max(0, fy) * 0.55;
  const body = g.createLinearGradient(-r, 0, r, 0);
  body.addColorStop(0, C.pinShade);
  body.addColorStop(0.32, C.pin);
  body.addColorStop(0.55, C.pin);
  body.addColorStop(1, "#bdb7cb");
  g.save();
  g.translate(sx, sy);
  // Its reflection in the oiled wood, while it stands.
  if (tilt < 0.4) {
    g.save();
    g.globalAlpha = 0.16 * (1 - tilt / 0.4);
    g.scale(1, -0.42);
    pinPath(g, h, r);
    g.fillStyle = body;
    g.fill();
    g.restore();
  }
  // Its shadow.
  g.fillStyle = "rgba(23, 21, 31, 0.2)";
  g.beginPath();
  g.ellipse(0, 0, r * 1.25, r * 0.45, 0, 0, Math.PI * 2);
  g.fill();
  g.rotate(ang);
  g.scale(1, squash);
  pinPath(g, h, r);
  g.fillStyle = body;
  g.fill();
  g.strokeStyle = "rgba(90, 84, 110, 0.35)";
  g.lineWidth = Math.max(0.5, r * 0.1);
  g.stroke();
  // The red neck stripes and a glint of light.
  g.fillStyle = C.stripe;
  g.fillRect(-r * 0.42, -h * 0.74, r * 0.84, Math.max(1, h * 0.035));
  g.fillRect(-r * 0.4, -h * 0.68, r * 0.8, Math.max(1, h * 0.035));
  g.fillStyle = "rgba(255, 255, 255, 0.9)";
  g.beginPath();
  g.ellipse(-r * 0.35, -h * 0.35, r * 0.12, h * 0.14, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** The standing pins of a 10-bit mask on their spots, back row first. */
export function paintRack(g: CanvasRenderingContext2D, v: View, standing: number) {
  for (const i of [6, 7, 8, 9, 3, 4, 5, 1, 2, 0]) if (standing & (1 << i)) paintPin(g, v, PIN_SPOTS[i][0], PIN_SPOTS[i][1], 0, 0, 0);
}

/** The ball at lane (x, y), rolled `roll` radians, in a colour; `lift` raises it (held). */
export function paintBall(g: CanvasRenderingContext2D, v: View, x: number, y: number, roll: number, colour: string, lift = 0) {
  const [sx, sy] = project(v, x, y);
  const r = LANE.ballRadius * scaleAt(v, y) * 1.08;
  const cy = sy - r - lift;
  g.save();
  // Reflection and shadow.
  const refl = g.createRadialGradient(sx, sy + r * 0.5, r * 0.1, sx, sy + r * 0.5, r);
  refl.addColorStop(0, hexA(colour, 0.22));
  refl.addColorStop(1, hexA(colour, 0));
  g.fillStyle = refl;
  g.beginPath();
  g.ellipse(sx, sy + r * 0.45, r * 0.95, r * 0.55, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = `rgba(23, 21, 31, ${0.28 - Math.min(0.15, lift / (r * 8))})`;
  g.beginPath();
  g.ellipse(sx, sy, r * 1.02, r * 0.32, 0, 0, Math.PI * 2);
  g.fill();
  // The ball: deep colour, lit from the upper left.
  const grad = g.createRadialGradient(sx - r * 0.35, cy - r * 0.42, r * 0.05, sx, cy, r * 1.05);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.16, colour);
  grad.addColorStop(0.7, shade(colour, 0.6));
  grad.addColorStop(1, shade(colour, 0.32));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(sx, cy, r, 0, Math.PI * 2);
  g.fill();
  // A pearl swirl that turns with the roll.
  g.save();
  g.beginPath();
  g.arc(sx, cy, r, 0, Math.PI * 2);
  g.clip();
  g.strokeStyle = "rgba(255, 255, 255, 0.16)";
  g.lineWidth = r * 0.16;
  const sw = -roll * 0.9;
  g.beginPath();
  g.ellipse(sx, cy + r * 0.2 * Math.sin(sw), r * 0.95, r * 0.42, sw * 0.3, 0, Math.PI * 2);
  g.stroke();
  g.restore();
  // Finger holes, turning with the roll (seen from behind: they rise over the top and dip).
  const phase = Math.cos(roll);
  if (phase > -0.2) {
    g.fillStyle = "rgba(14, 12, 20, 0.85)";
    const hy = cy - r * 0.15 - r * 0.45 * Math.sin(roll);
    const hr = r * 0.12 * Math.max(0.3, phase);
    for (const [dx, dy] of [
      [-0.2, 0],
      [0.2, 0],
      [0, 0.32],
    ])
      if (Math.abs(hy + dy * r - cy) < r * 0.85) {
        g.beginPath();
        g.ellipse(sx + dx * r, hy + dy * r, hr, hr * Math.max(0.35, phase), 0, 0, Math.PI * 2);
        g.fill();
      }
  }
  // The highlight.
  g.fillStyle = "rgba(255, 255, 255, 0.55)";
  g.beginPath();
  g.ellipse(sx - r * 0.38, cy - r * 0.45, r * 0.22, r * 0.12, -0.6, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex: string, k: number): string {
  const [r, g, b] = channels(hex);
  return `rgb(${Math.round(r * k)}, ${Math.round(g * k)}, ${Math.round(b * k)})`;
}
function hexA(hex: string, a: number): string {
  const [r, g, b] = channels(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** A guide down the lane from where the ball waits: dashed, fading toward the pins. */
export function paintGuide(g: CanvasRenderingContext2D, v: View, x: number, aim = 0) {
  g.save();
  g.lineWidth = 2;
  g.setLineDash([6, 8]);
  const steps = 14;
  for (let i = 0; i < steps; i++) {
    const y0 = BALL_Y + 0.3 + (i / steps) * (LANE.length * 0.7);
    const y1 = BALL_Y + 0.3 + ((i + 1) / steps) * (LANE.length * 0.7);
    const a = project(v, x + aim * y0 * (12 / LANE.length), y0);
    const b = project(v, x + aim * y1 * (12 / LANE.length), y1);
    g.strokeStyle = hexA(brand.purple, 0.55 * (1 - i / steps));
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
  }
  g.restore();
}
