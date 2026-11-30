// Tiles several pictures into one PNG with sharp (requirement 6.5, the preview loop in #3d-assets).

import sharp, { type OverlayOptions } from "sharp";

export type Tile = { left: number; top: number };
export type Layout = { cols: number; rows: number; width: number; height: number; tiles: Tile[] };

/** Where `n` tiles of `tileW` x `tileH` go in `cols` columns with `gap` pixels between and around. */
export function tileLayout(n: number, cols: number, tileW: number, tileH: number, gap = 8): Layout {
  if (n < 1) throw new Error("a contact sheet needs at least one picture");
  const c = Math.max(1, Math.min(Math.floor(cols), n));
  const rows = Math.ceil(n / c);
  const tiles = Array.from({ length: n }, (_, i) => ({ left: gap + (i % c) * (tileW + gap), top: gap + Math.floor(i / c) * (tileH + gap) }));
  return { cols: c, rows, width: gap + c * (tileW + gap), height: gap + rows * (tileH + gap), tiles };
}

/** Default columns: 2 for up to 4 pictures, else 3. */
export const defaultCols = (n: number): number => (n <= 4 ? Math.min(n, 2) : 3);

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * One PNG of `images` (any format sharp reads), each scaled to `tileWidth` wide (height from the
 * first picture's aspect), with its label in the corner when given.
 */
export async function contactSheet(images: Buffer[], opts: { cols?: number; tileWidth?: number; labels?: string[]; gap?: number } = {}): Promise<{ png: Buffer; layout: Layout; tile: { width: number; height: number } }> {
  if (images.length === 0) throw new Error("a contact sheet needs at least one picture");
  const first = await sharp(images[0]).metadata();
  const tileW = opts.tileWidth ?? 960;
  const tileH = Math.round((tileW * (first.height ?? 1)) / (first.width ?? 1));
  const layout = tileLayout(images.length, opts.cols ?? defaultCols(images.length), tileW, tileH, opts.gap ?? 8);
  const tiles = await Promise.all(images.map((img) => sharp(img).resize(tileW, tileH, { fit: "cover" }).png().toBuffer()));
  const composites: OverlayOptions[] = tiles.map((input, i) => ({ input, ...layout.tiles[i] }));
  for (const [i, label] of (opts.labels ?? []).entries()) {
    if (!label || i >= tiles.length) continue;
    const w = Math.min(tileW, 24 + label.length * 13);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="34"><rect width="100%" height="100%" rx="6" fill="black" fill-opacity="0.6"/><text x="12" y="23" font-family="Helvetica, Arial, sans-serif" font-size="20" fill="white">${escapeXml(label)}</text></svg>`;
    composites.push({ input: Buffer.from(svg), left: layout.tiles[i].left + 8, top: layout.tiles[i].top + 8 });
  }
  const png = await sharp({ create: { width: layout.width, height: layout.height, channels: 3, background: "#1c1c1e" } })
    .composite(composites)
    .png()
    .toBuffer();
  return { png, layout, tile: { width: tileW, height: tileH } };
}
