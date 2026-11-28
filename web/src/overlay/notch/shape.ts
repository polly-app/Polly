// The notch shape: sizes and the dissolve masks. The shape is always at the top centre of the page.
// The app tells the page the notch's size (`companion.display { notch: { w, h } }`); on a Mac with
// no notch the app sends the size of the pill it draws instead.

import { covered } from "./dither";

export type Size = { w: number; h: number };
export type Rect = { x: number; y: number; w: number; h: number };

/** Used until the app says otherwise (a browser, the demo): about a 14-inch MacBook's notch. */
export const DEFAULT_NOTCH: Size = { w: 185, h: 32 };

/** Room each side of the notch for the parrot (left) and the word (right). */
export const WING = 120;

/** The body under the bar (caption lines, steps, the voice bar). */
export const BODY_W = 440;

/** The bar while something shows: the notch with a wing each side, the notch's height. */
export function barRect(notch: Size, viewportW: number): Rect {
  const w = Math.min(notch.w + 2 * WING, viewportW);
  return { x: Math.round((viewportW - w) / 2), y: 0, w, h: notch.h };
}

/** Idle, the shape is exactly the notch. Used to size the grown-in start of the clip. */
export function notchRect(notch: Size, viewportW: number): Rect {
  return { x: Math.round((viewportW - notch.w) / 2), y: 0, w: notch.w, h: notch.h };
}

/** The bar's clip when folded into the notch: inset on each side by one wing. */
export function foldedInset(notch: Size, viewportW: number): { left: number; right: number } {
  const bar = barRect(notch, viewportW);
  const n = notchRect(notch, viewportW);
  return { left: n.x - bar.x, right: bar.x + bar.w - (n.x + n.w) };
}

/** Grow and fold times; the spring itself (`--cp-spring`) is in notch.css. */
export const GROW_MS = 460;
export const FOLD_MS = 320;

/** The dissolve steps of a grow or fold: the share of the edge's pixels drawn at each step. */
export const DISSOLVE_STEPS = [0.25, 0.5, 0.75, 1] as const;
export const DISSOLVE_STEP_MS = 60;

/** The 4x4 cells a dissolve draws at `coverage`, row by row. */
export function dissolveCells(coverage: number): boolean[] {
  const out: boolean[] = [];
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) out.push(covered(x, y, coverage));
  return out;
}

/** A CSS `mask-image` value for a dissolve step: 1 px cells tiled at 4 px (use `mask-size: 4px`). */
export function dissolveMask(coverage: number): string {
  const cells = dissolveCells(coverage);
  const rects = cells.map((on, i) => (on ? `<rect x='${i % 4}' y='${Math.floor(i / 4)}' width='1' height='1'/>` : "")).join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='4' height='4' shape-rendering='crispEdges'>${rects}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
