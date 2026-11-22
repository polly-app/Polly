// An agent's banner pattern, as numbers: three tones of its colour, and the tone of each pixel
// cell at a moment. Pure (no DOM), so it is tested on its own; `Banner.tsx` paints it.
//
// Each pattern is a field of values from 0 to 1 that drifts slowly with time. An ordered 4x4
// Bayer threshold turns the field into the three tones, which gives the soft pixel-dither look.

import { brand } from "../../../shared/brand";
import type { BannerColor, BannerPattern } from "../../hub/contract";

/** Deep, mid and light tones per colour: the light one is the background. */
export const TONES: Record<BannerColor, [string, string, string]> = {
  purple: ["#4b3bd6", "#7d6ff5", "#c9c2ff"],
  lilac: ["#7b5fd1", "#a993ec", "#e3dbfb"],
  blue: ["#2f6fd8", brand.blue, "#c7defc"],
  lime: ["#5f8f12", "#9cc93a", "#e2f4b3"],
  yellow: ["#b98200", "#efb92a", "#fbe7a6"],
  pink: ["#c23d82", "#ec74b2", "#f9cfe5"],
  orange: ["#c25a12", "#f08a3c", "#fbd6b6"],
  teal: ["#0f7f78", "#2fb3a8", "#bfece6"],
};

export const COLORS = Object.keys(TONES) as BannerColor[];
export const PATTERNS: BannerPattern[] = ["dither", "grid", "waves", "rings", "stripes"];
export const PATTERN_LABEL: Record<BannerPattern, string> = { dither: "Dither", grid: "Grid", waves: "Waves", rings: "Rings", stripes: "Stripes" };

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

/** A small, stable number from a string: each agent's banner sits a little differently. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

const hash = (x: number, y: number, s: number) => {
  const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * The field's value at cell (x, y) of a cols x rows banner, at time t (seconds). Every pattern
 * fades from the deep tone at the top-right to the light one at the bottom-left, so names and
 * faces placed bottom-left stay readable.
 */
export function field(pattern: BannerPattern, x: number, y: number, cols: number, rows: number, t: number, seed: number): number {
  const u = x / Math.max(1, cols - 1);
  const v = y / Math.max(1, rows - 1);
  // The base slope: high at the top right.
  const slope = 0.62 * u + 0.38 * (1 - v);
  let wave = 0;
  switch (pattern) {
    case "dither":
      wave = 0.18 * Math.sin(u * 6 + t * 0.5 + seed * 6) + 0.14 * Math.sin(v * 5 - t * 0.35 + u * 3);
      break;
    case "grid": {
      const cx = Math.floor(x / 4);
      const cy = Math.floor(y / 4);
      const phase = hash(cx, cy, seed) * Math.PI * 2;
      wave = 0.26 * Math.sin(t * 0.9 + phase) * (x % 4 === 3 || y % 4 === 3 ? 0.2 : 1);
      break;
    }
    case "waves":
      wave = 0.24 * Math.sin(v * 9 + Math.sin(u * 4 + seed * 5) * 1.6 - t * 0.8);
      break;
    case "rings": {
      const dx = (u - 0.82) * cols;
      const dy = (v - 0.2) * rows;
      wave = 0.24 * Math.sin(Math.hypot(dx, dy) * 0.42 - t * 1.1 + seed * 6);
      break;
    }
    case "stripes":
      wave = 0.22 * Math.sin((x + y) * 0.55 - t * 1.2 + seed * 6);
      break;
  }
  return Math.min(1, Math.max(0, slope + wave));
}

/** The tone (0 deep, 1 mid, 2 light) of a cell: the field, dithered. */
export function toneAt(pattern: BannerPattern, x: number, y: number, cols: number, rows: number, t: number, seed: number): 0 | 1 | 2 {
  const value = field(pattern, x, y, cols, rows, t, seed) * 2;
  const threshold = BAYER[(y % 4) * 4 + (x % 4)];
  const level = value + threshold - 0.5;
  return level >= 1.5 ? 0 : level >= 0.5 ? 1 : 2;
}

export function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** An agent's banner: its own, or a stable one from its id (the Chief is purple). */
export function bannerOf(agent: { id: string; role?: string; banner?: { color: BannerColor; pattern: BannerPattern } }): { color: BannerColor; pattern: BannerPattern } {
  if (agent.banner) return agent.banner;
  if (agent.role === "chief") return { color: "purple", pattern: "dither" };
  const s = seedOf(agent.id);
  return { color: COLORS[Math.floor(s * COLORS.length) % COLORS.length], pattern: PATTERNS[Math.floor(s * 97) % PATTERNS.length] };
}
