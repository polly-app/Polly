// The one dither helper of the companion's look (steering design.md, "Companion"): an ordered
// 4x4 Bayer dither. Pure functions give fixed output for fixed input; the canvas helpers draw
// that output at an integer scale with no smoothing. Never used on text or on guide strokes.

export type RGB = readonly [number, number, number];

/** The 4x4 Bayer matrix, values 0..15. */
export const BAYER4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** Threshold for a pixel, in (0, 1): (bayer + 0.5) / 16. */
export function threshold(x: number, y: number): number {
  return (BAYER4[y & 3][x & 3] + 0.5) / 16;
}

/** Is pixel (x, y) drawn when `coverage` (0..1) of the area is covered? A dissolve mask. */
export function covered(x: number, y: number, coverage: number): boolean {
  return coverage > threshold(x, y);
}

function nearest(r: number, g: number, b: number, palette: readonly RGB[]): RGB {
  let best = palette[0];
  let bestD = Infinity;
  for (const p of palette) {
    const d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/**
 * Dithers RGBA pixels to a palette. Each channel is nudged by the Bayer threshold (`spread` is the
 * full swing in 0..255) before the nearest palette colour is picked. Alpha is made hard: a pixel
 * is opaque when its alpha beats the threshold, so a sprite has a pixel edge, not a soft one.
 */
export function ditherRGBA(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  palette: readonly RGB[],
  spread = 64,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const t = threshold(x, y);
      if (data[i + 3] / 255 <= t) continue; // stays transparent
      const nudge = (t - 0.5) * spread;
      const [r, g, b] = nearest(data[i] + nudge, data[i + 1] + nudge, data[i + 2] + nudge, palette);
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = 255;
    }
  }
  return out;
}

/** The voice level (0..1) as a row of cells: which are on. The partly lit cell is a dither step. */
export function levelCells(level: number, cells: number): boolean[] {
  const l = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
  const lit = l * cells;
  const whole = Math.floor(lit);
  return Array.from({ length: cells }, (_, i) => i < whole || (i === whole && covered(i, 0, lit - whole)));
}

/** Draws pixels (an RGBA grid) at an integer scale, no smoothing. */
export function drawPixels(ctx: CanvasRenderingContext2D, px: Uint8ClampedArray, w: number, h: number, scale: number) {
  const img = new ImageData(new Uint8ClampedArray(px), w, h);
  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  tmp.getContext("2d")!.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, 0, 0, w * Math.max(1, Math.round(scale)), h * Math.max(1, Math.round(scale)));
}
