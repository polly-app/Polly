// Picture diffs for screenshot_diff: per pixel, with a small tolerance so encoder and dithering
// noise is not a change. `diffPixels` is pure; `diffImages` decodes with sharp and draws the
// diff picture (the new shot dimmed, changed pixels in red, their bounding box outlined).

import sharp from "sharp";

export type DiffStats = {
  width: number;
  height: number;
  changed: number;
  total: number;
  /** Changed pixels in percent of all, 3 decimals. */
  pct: number;
  /** Bounding box of the changed pixels, or null when none changed. */
  bbox: { x: number; y: number; width: number; height: number } | null;
  /** The largest channel difference seen (0 to 255). */
  maxDelta: number;
};

/**
 * Compares two raw pictures of the same size and channel count. A pixel changed when any of its
 * first three channels differs by more than `tolerance` (0 to 255). Returns the stats and a mask
 * (1 per changed pixel).
 */
export function diffPixels(a: Uint8Array, b: Uint8Array, width: number, height: number, channels: number, tolerance: number): { stats: DiffStats; mask: Uint8Array } {
  if (a.length !== b.length || a.length !== width * height * channels) throw new Error(`the pictures differ in size (${a.length} and ${b.length} bytes for ${width}x${height}x${channels})`);
  const mask = new Uint8Array(width * height);
  let changed = 0;
  let maxDelta = 0;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  const rgb = Math.min(channels, 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const o = p * channels;
      let d = 0;
      for (let c = 0; c < rgb; c++) d = Math.max(d, Math.abs(a[o + c] - b[o + c]));
      if (d > maxDelta) maxDelta = d;
      if (d <= tolerance) continue;
      mask[p] = 1;
      changed++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const total = width * height;
  return {
    stats: {
      width,
      height,
      changed,
      total,
      pct: Math.round((changed / total) * 100_000) / 1000,
      bbox: changed ? { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 } : null,
      maxDelta,
    },
    mask,
  };
}

/** Pass when the changed share is at or under the threshold (percent). */
export const diffPasses = (stats: DiffStats, thresholdPct: number): boolean => stats.pct <= thresholdPct;

/**
 * The diff picture: `current` greyed to a third, changed pixels in red, the bounding box of the
 * change outlined in yellow. Raw RGB in, raw RGB out.
 */
export function diffPicture(current: Uint8Array, channels: number, mask: Uint8Array, stats: DiffStats): Uint8Array {
  const { width, height } = stats;
  const out = new Uint8Array(width * height * 3);
  for (let p = 0; p < width * height; p++) {
    const o = p * channels;
    const q = p * 3;
    if (mask[p]) {
      out[q] = 255;
      out[q + 1] = 24;
      out[q + 2] = 64;
    } else {
      const grey = Math.round((current[o] * 0.299 + current[o + 1] * 0.587 + current[o + 2] * 0.114) / 3);
      out[q] = out[q + 1] = out[q + 2] = grey;
    }
  }
  const b = stats.bbox;
  if (b) {
    const dot = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const q = (y * width + x) * 3;
      out[q] = 255;
      out[q + 1] = 214;
      out[q + 2] = 10;
    };
    for (let t = 0; t < 2; t++) {
      for (let x = b.x - 2; x <= b.x + b.width + 1; x++) (dot(x, b.y - 2 + t), dot(x, b.y + b.height + 1 - t));
      for (let y = b.y - 2; y <= b.y + b.height + 1; y++) (dot(b.x - 2 + t, y), dot(b.x + b.width + 1 - t, y));
    }
  }
  return out;
}

export type ImageDiff = { stats: DiffStats; png: Buffer };

/** Decodes both pictures, compares them, draws the diff PNG. Throws the words when sizes differ. */
export async function diffImages(baseline: Buffer, current: Buffer, tolerance: number): Promise<ImageDiff> {
  const a = await sharp(baseline).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const b = await sharp(current).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (a.info.width !== b.info.width || a.info.height !== b.info.height)
    throw new Error(`the baseline is ${a.info.width}x${a.info.height} and the new shot ${b.info.width}x${b.info.height}: the page size or scale changed (open the page with the baseline's size, or save the baseline again)`);
  const { stats, mask } = diffPixels(a.data, b.data, a.info.width, a.info.height, a.info.channels, tolerance);
  const pic = diffPicture(b.data, b.info.channels, mask, stats);
  const png = await sharp(pic, { raw: { width: stats.width, height: stats.height, channels: 3 } }).png().toBuffer();
  return { stats, png };
}
