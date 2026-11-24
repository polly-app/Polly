// The photographs in the framed art (art_1 hangs portrait, art_2 landscape). CC0 photos from
// StockSnap, cropped to each frame's picture and encoded with the interior textures
// (`public/textures/interior/art_<photo>_diff.*`, scripts/textures/manifest.mjs). Credits are in
// public/models/interior/CREDITS.md.
//
// Pure: no React, Three.js or DOM imports.

export const PORTRAIT_PHOTOS = ["pastel_ocean", "desert_dune", "stone_glass", "sand_waves"] as const;
export const LANDSCAPE_PHOTOS = ["cloud_sunrise", "mountain_lake", "ocean_coast", "lake_reflection"] as const;

export type PortraitPhoto = (typeof PORTRAIT_PHOTOS)[number];
export type LandscapePhoto = (typeof LANDSCAPE_PHOTOS)[number];

/** A frame with its photo: `art_1_<portrait>` or `art_2_<landscape>`. */
export type ArtName = `art_1_${PortraitPhoto}` | `art_2_${LandscapePhoto}`;

/**
 * Gives each frame on a floor its photo: frames of one shape take the photos in turn, starting at
 * a place that moves with the level, so neighbouring frames and the same wall on the next floor
 * differ.
 */
export function hangPhotos<T extends { name: string }>(props: T[], level: number): void {
  let portrait = Math.abs(level);
  let landscape = Math.abs(level) * 3;
  for (const p of props) {
    if (p.name === "art_1") p.name = `art_1_${PORTRAIT_PHOTOS[portrait++ % PORTRAIT_PHOTOS.length]}`;
    else if (p.name === "art_2") p.name = `art_2_${LANDSCAPE_PHOTOS[landscape++ % LANDSCAPE_PHOTOS.length]}`;
  }
}
