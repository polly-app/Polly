// The notch's pixel art, drawn in code on a tiny grid with the Bayer dither (dither.ts):
//  - the mascot: Polly's visor (the app icon's mark) with two eyes that blink, look and squint,
//  - the glyph on the right wing: a voice meter (listening, speaking), a dither wave (thinking)
//    and a scan bar (looking).
// Each `draw*` paints one frame for a time `t` in seconds onto a grid of cells. Pure maths per
// cell, so a test can read the cells back.

import { brand } from "../../shared/brand";
import type { Phase } from "./reducer";
import { threshold } from "./dither";

export type Paint = (x: number, y: number, color: string) => void;

/** The mascot's grid. Drawn at 2 css px per cell: 44 x 26 px. */
export const MASCOT = { w: 22, h: 13 } as const;

const VISOR_A = 10.6;
const VISOR_B = 6.3;

/** Is cell (x, y) inside the visor? A superellipse with a nose cut at the bottom middle. */
export function inVisor(x: number, y: number): boolean {
  const cx = (MASCOT.w - 1) / 2;
  const cy = (MASCOT.h - 1) / 2;
  const dx = Math.abs(x - cx) / VISOR_A;
  const dy = Math.abs(y - cy) / VISOR_B;
  if (dx ** 3.2 + dy ** 3.2 > 1) return false;
  // The nose bridge: a small arch cut from the bottom edge.
  const nose = MASCOT.h - 1 - y;
  if (nose <= 2 && Math.abs(x - cx) < 2.6 - nose * 0.8) return false;
  return true;
}

export type Eyes = "open" | "shut" | "left" | "right" | "squint" | "happy";

/** Which eyes the mascot wears at `t` in `phase`: a blink now and then, a look around while looking. */
export function eyesAt(phase: Phase, t: number): Eyes {
  const blink = t % 3.7 > 3.55;
  if (phase === "looking") return blink ? "shut" : Math.floor(t / 0.9) % 2 === 0 ? "left" : "right";
  if (phase === "thinking" || phase === "working") return blink ? "shut" : "squint";
  if (phase === "speaking") return blink ? "shut" : t % 2.4 < 1.2 ? "happy" : "open";
  return blink ? "shut" : "open";
}

/** One frame of the mascot. The visor is white at the top and dithers to sky blue at the bottom. */
export function drawMascot(paint: Paint, phase: Phase, t: number): void {
  const bob = phase === "listening" || phase === "speaking" ? (Math.floor(t * 3.2) % 2 === 0 ? 0 : 1) : 0;
  for (let y = 0; y < MASCOT.h; y++) {
    for (let x = 0; x < MASCOT.w; x++) {
      if (!inVisor(x, y - bob)) continue;
      const v = (y - bob) / (MASCOT.h - 1);
      // White on top, lilac across the middle, blue below: two dithered bands.
      const c = v < 0.42 ? brand.white : v < 0.7 ? (v - 0.42) / 0.28 > threshold(x, y) ? brand.lilac : brand.white : (v - 0.7) / 0.3 > threshold(x, y) ? brand.blue : brand.lilac;
      paint(x, y, c);
    }
  }
  const eyes = eyesAt(phase, t);
  const ey = 5 + bob;
  const left = 6;
  const right = 14;
  const ink = brand.ink;
  const eye = (cx: number, dx: number) => {
    if (eyes === "shut") {
      paint(cx + dx, ey + 1, ink);
      paint(cx + dx + 1, ey + 1, ink);
    } else if (eyes === "squint") {
      paint(cx, ey + 1, ink);
      paint(cx + 1, ey + 1, ink);
      paint(cx + 2, ey + 1, ink);
    } else if (eyes === "happy") {
      paint(cx, ey + 1, ink);
      paint(cx + 1, ey, ink);
      paint(cx + 2, ey + 1, ink);
    } else {
      const shift = eyes === "left" ? -1 : eyes === "right" ? 1 : 0;
      for (let yy = 0; yy < 3; yy++) for (let xx = 0; xx < 2; xx++) paint(cx + dx + xx + shift, ey + yy - 1, ink);
    }
  };
  eye(left, 0);
  eye(right, 0);
}

/** The right wing's glyph grid. Drawn at 2 css px per cell: 40 x 16 px. */
export const GLYPH = { w: 20, h: 8 } as const;

const columnHeight = (level: number, x: number, t: number) => {
  // Each column swings around the level at its own pace, so the meter reads as a voice.
  const wobble = 0.55 + 0.45 * Math.sin(t * 9 + x * 1.7) * Math.sin(t * 4.3 + x * 0.9);
  return Math.max(1, Math.round(level * wobble * GLYPH.h + (level > 0.04 ? 1 : 0)));
};

/** One frame of the phase glyph. `level` is the mic (listening) or Polly's voice (speaking), 0..1. */
export function drawGlyph(paint: Paint, phase: Phase, t: number, level: number): void {
  const { w, h } = GLYPH;
  if (phase === "listening" || phase === "speaking") {
    const hi = phase === "listening" ? brand.white : brand.lilac;
    const lo = phase === "listening" ? brand.lilac : brand.purple;
    // Ten columns, one cell gap: a pixel equaliser, mirrored about the middle row.
    for (let c = 0; c < w / 2; c++) {
      const x = c * 2;
      const hgt = Math.min(h, columnHeight(Math.max(0.08, level), c, t));
      const top = Math.floor((h - hgt) / 2);
      for (let y = top; y < top + hgt; y++) {
        const edge = y === top || y === top + hgt - 1;
        paint(x, y, edge && hgt > 2 ? lo : hi);
      }
    }
    return;
  }
  if (phase === "thinking" || phase === "working") {
    // Three pixel blocks that bob in turn and dissolve in and out through the Bayer dither: the
    // block at its crest is solid white, the ones behind it break up into lilac pixels.
    const size = 4;
    const left = Math.floor((w - (size * 3 + 4)) / 2);
    for (let i = 0; i < 3; i++) {
      const phaseT = t * 5.2 - i * 0.95;
      const coverage = 0.28 + 0.72 * ((Math.sin(phaseT) + 1) / 2);
      const lift = Math.round(((Math.sin(phaseT) + 1) / 2) * 2);
      const x0 = left + i * (size + 2);
      const y0 = Math.floor((h - size) / 2) + 1 - lift;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (coverage > threshold(x0 + x, y0 + y)) paint(x0 + x, y0 + y, coverage > 0.82 ? brand.white : coverage > 0.5 ? brand.lilac : brand.purple);
        }
      }
    }
    return;
  }
  if (phase === "looking") {
    // A scan bar sweeping across, with a dithered trail behind it.
    const span = w + 6;
    const pos = (t * 22) % (span * 2);
    const head = pos < span ? pos - 3 : span * 2 - pos - 3;
    const dir = pos < span ? 1 : -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = (head - x) * dir; // cells behind the head (in its direction of travel)
        if (Math.abs(x - head) < 1) paint(x, y, brand.white);
        else if (d > 0 && d < 7 && 1 - d / 7 > threshold(x, y)) paint(x, y, brand.blue);
      }
    }
  }
}

/** A tiny looping pixel spinner for a running step: 3x3 cells, one lit cell runs round the edge. */
export const SPIN_CELLS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [2, 0],
  [2, 1],
  [2, 2],
  [1, 2],
  [0, 2],
  [0, 1],
];
