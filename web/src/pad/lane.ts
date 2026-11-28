// The phone's bowling lane: the lane seen from behind the bowler in perspective (as on TV), drawn on
// a 2D canvas. Lane frame as the shared roll's: x across (+ right), y down the lane from the foul
// line, metres. Pure drawing helpers; Bowling.tsx owns the canvas and the clock.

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
/** Where the ball waits on the approach. */
export const BALL_Y = -0.45;
const HALF = LANE.width / 2;
const OUTER = HALF + LANE.gutter;

export type View = { w: number; h: number; top: number; bottom: number; hf: number; hy: number; k: number };

/** The projection for a canvas of w x h (CSS pixels), with room kept at the top and bottom. */
export function viewFor(w: number, h: number, top = 26, bottom = 70): View {
  const a = 1 / (NEAR_Y + BACK);
  const b = 1 / (stretch(FAR_Y) + BACK);
  const hf = (h - bottom - top) / (a - b);
  const hy = top - hf * b;
  // The lane and its gutters fill 88% of the width at the near end.
  const k = ((0.88 * w) / (2 * OUTER)) * (NEAR_Y + BACK);
  return { w, h, top, bottom, hf, hy, k };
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
  floor: "#eceaf2",
  wood: "#e9c995",
  woodFar: "#d8b27a",
  board: "rgba(120, 78, 30, 0.10)",
  gutter: "#3a3846",
  gutterEdge: brand.purple,
  arrows: "rgba(80, 52, 20, 0.55)",
  foul: "#c2410c",
  deck: "#f3e3c3",
  pit: "#17151f",
  pin: "#ffffff",
  pinShade: "#d9d6e2",
  stripe: "#dc2626",
};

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

/** The lane, gutters, approach, arrows, dots and the foul line. */
export function paintLane(g: CanvasRenderingContext2D, v: View) {
  g.fillStyle = C.floor;
  g.fillRect(0, 0, v.w, v.h);
  // The pit behind the deck.
  g.fillStyle = C.pit;
  quad(g, v, -OUTER, OUTER, LANE.length + 1.0, FAR_Y);
  g.fill();
  // Gutters.
  g.fillStyle = C.gutter;
  quad(g, v, -OUTER, -HALF, NEAR_Y, LANE.length + 1.0);
  g.fill();
  quad(g, v, HALF, OUTER, NEAR_Y, LANE.length + 1.0);
  g.fill();
  // The wood, a little darker far away.
  const [, ny] = project(v, 0, NEAR_Y);
  const [, fy] = project(v, 0, LANE.length + 1.0);
  const grad = g.createLinearGradient(0, ny, 0, fy);
  grad.addColorStop(0, C.wood);
  grad.addColorStop(1, C.woodFar);
  g.fillStyle = grad;
  quad(g, v, -HALF, HALF, NEAR_Y, LANE.length + 1.0);
  g.fill();
  // The pin deck, lighter.
  g.fillStyle = C.deck;
  quad(g, v, -HALF, HALF, LANE.length - 0.45, LANE.length + 1.0);
  g.fill();
  // Boards.
  g.strokeStyle = C.board;
  g.lineWidth = 1;
  for (let i = 1; i < 39; i++) {
    const x = -HALF + (i * LANE.width) / 39;
    const a = project(v, x, NEAR_Y);
    const b = project(v, x, LANE.length + 1.0);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
  }
  // Gutter edges in the brand's purple.
  g.strokeStyle = C.gutterEdge;
  g.lineWidth = 2;
  for (const x of [-HALF, HALF]) {
    const a = project(v, x, NEAR_Y);
    const b = project(v, x, LANE.length + 1.0);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
  }
  // The foul line.
  g.strokeStyle = C.foul;
  g.lineWidth = 2;
  const f0 = project(v, -HALF, 0);
  const f1 = project(v, HALF, 0);
  g.beginPath();
  g.moveTo(f0[0], f0[1]);
  g.lineTo(f1[0], f1[1]);
  g.stroke();
  // Targeting arrows at 15 ft, dots at 7 ft.
  g.fillStyle = C.arrows;
  const board = LANE.width / 39;
  for (const n of [5, 10, 15, 20, 25, 30, 35]) {
    const x = -HALF + n * board;
    const y = 4.57 + Math.abs(n - 20) * 0.06;
    const tip = project(v, x, y);
    const l = project(v, x - board * 0.9, y - 0.42);
    const r = project(v, x + board * 0.9, y - 0.42);
    g.beginPath();
    g.moveTo(tip[0], tip[1]);
    g.lineTo(l[0], l[1]);
    g.lineTo(r[0], r[1]);
    g.closePath();
    g.fill();
  }
  for (const n of [3, 5, 8, 11, 14, 26, 29, 32, 35, 37]) {
    const [x, y] = project(v, -HALF + n * board, 2.13);
    g.beginPath();
    g.arc(x, y, Math.max(1, scaleAt(v, 2.13) * 0.012), 0, Math.PI * 2);
    g.fill();
  }
}

/**
 * One pin at lane (x, y), tipped `tilt` (0 standing, 1 lying) toward lane direction (fx, fy).
 * Standing pins are drawn upright; a falling one leans over on screen and settles flat.
 */
export function paintPin(g: CanvasRenderingContext2D, v: View, x: number, y: number, tilt: number, fx: number, fy: number) {
  const [sx, sy] = project(v, x, y);
  const s = scaleAt(v, y);
  // Seen from above the bowler's head: pins a little shorter than they are wide apart.
  const h = LANE.pinHeight * s * 0.8;
  const r = LANE.pinRadius * s * 1.2;
  // On screen, the fall leans left or right by the fall's sideways part, and shortens by its depth.
  const lean = Math.max(-1, Math.min(1, fx * 1.6 + (fx === 0 && fy === 0 ? 0 : fy * 0.15)));
  const ang = tilt * (Math.PI / 2) * (Math.abs(lean) < 0.25 ? (lean < 0 ? -0.35 : 0.35) : lean);
  const squash = 1 - tilt * Math.max(0, fy) * 0.55;
  g.save();
  g.translate(sx, sy);
  g.globalAlpha = 1 - tilt * 0.25;
  // Its shadow.
  g.fillStyle = "rgba(23, 21, 31, 0.18)";
  g.beginPath();
  g.ellipse(0, 0, r * 1.2, r * 0.45, 0, 0, Math.PI * 2);
  g.fill();
  g.rotate(ang);
  g.scale(1, squash);
  // Body: a bottle shape, belly low, a narrow neck, a round head.
  g.fillStyle = C.pin;
  g.strokeStyle = C.pinShade;
  g.lineWidth = Math.max(0.6, r * 0.18);
  g.beginPath();
  g.moveTo(-r * 0.55, 0);
  g.bezierCurveTo(-r * 1.15, -h * 0.25, -r * 0.95, -h * 0.5, -r * 0.42, -h * 0.66);
  g.bezierCurveTo(-r * 0.3, -h * 0.72, -r * 0.62, -h * 0.92, -r * 0.18, -h);
  g.lineTo(r * 0.18, -h);
  g.bezierCurveTo(r * 0.62, -h * 0.92, r * 0.3, -h * 0.72, r * 0.42, -h * 0.66);
  g.bezierCurveTo(r * 0.95, -h * 0.5, r * 1.15, -h * 0.25, r * 0.55, 0);
  g.closePath();
  g.fill();
  g.stroke();
  // The red neck stripes.
  g.fillStyle = C.stripe;
  g.fillRect(-r * 0.42, -h * 0.74, r * 0.84, Math.max(1, h * 0.035));
  g.fillRect(-r * 0.4, -h * 0.68, r * 0.8, Math.max(1, h * 0.035));
  g.restore();
}

/** The standing pins of a 10-bit mask on their spots, back row first. */
export function paintRack(g: CanvasRenderingContext2D, v: View, standing: number) {
  for (const i of [6, 7, 8, 9, 3, 4, 5, 1, 2, 0]) if (standing & (1 << i)) paintPin(g, v, PIN_SPOTS[i][0], PIN_SPOTS[i][1], 0, 0, 0);
}

/** The ball at lane (x, y), rolled `roll` radians, in a colour. */
export function paintBall(g: CanvasRenderingContext2D, v: View, x: number, y: number, roll: number, colour: string, lift = 0) {
  const [sx, sy] = project(v, x, y);
  const r = LANE.ballRadius * scaleAt(v, y) * 1.08;
  g.save();
  g.fillStyle = "rgba(23, 21, 31, 0.22)";
  g.beginPath();
  g.ellipse(sx, sy, r * 1.05, r * 0.36, 0, 0, Math.PI * 2);
  g.fill();
  const cy = sy - r - lift;
  const grad = g.createRadialGradient(sx - r * 0.35, cy - r * 0.4, r * 0.1, sx, cy, r);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.25, colour);
  grad.addColorStop(1, shade(colour));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(sx, cy, r, 0, Math.PI * 2);
  g.fill();
  // Finger holes, turning with the roll (seen from behind: they rise and dip).
  const phase = Math.cos(roll);
  if (phase > -0.2) {
    g.fillStyle = "rgba(18, 17, 22, 0.75)";
    const hy = cy - r * 0.15 - r * 0.45 * Math.sin(roll);
    const hr = r * 0.11 * Math.max(0.3, phase);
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
  g.restore();
}

function shade(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(c * 0.45);
  return `rgb(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

/** A faint guide straight down the lane from where the ball waits. */
export function paintGuide(g: CanvasRenderingContext2D, v: View, x: number) {
  g.save();
  g.strokeStyle = "rgba(91, 75, 255, 0.45)";
  g.lineWidth = 2;
  g.setLineDash([6, 8]);
  const a = project(v, x, BALL_Y + 0.3);
  const b = project(v, x, LANE.length - 0.6);
  g.beginPath();
  g.moveTo(a[0], a[1]);
  g.lineTo(b[0], b[1]);
  g.stroke();
  g.restore();
}
