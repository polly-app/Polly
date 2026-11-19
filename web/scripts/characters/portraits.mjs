// Sticker portraits for the flat UI (the tablet's people list, the chat, the map): a square
// head-and-shoulders crop of each avatar, on a clear background, from Rocketbox's own preview
// render (cached by build.sh in $ROCKETBOX_CACHE/raw/<name>/<name>.png; it has an alpha channel).
//
//   node scripts/characters/portraits.mjs            # every avatar with a GLB
//   node scripts/characters/portraits.mjs Male_Adult_04 ...
//
// The head is found from the picture itself: the top of the hair, the head's centre in the band
// just below it, and the figure's height for the scale. The UI adds the sticker edge and shadow.

import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "../..");
const CHARS = join(WEB, "public/models/characters");
const OUT = join(CHARS, "portraits");
const CACHE = process.env.ROCKETBOX_CACHE ?? join(homedir(), ".cache/polly-rocketbox");
const SIZE = 256;

mkdirSync(OUT, { recursive: true });
const names = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(CHARS)
      .filter((f) => f.endsWith(".glb"))
      .map((f) => f.slice(0, -4));

for (const name of names) {
  const src = join(CACHE, "raw", name, `${name}.png`);
  if (!existsSync(src)) {
    console.log(`SKIP ${name}: no preview render at ${src} (run build.sh avatars first)`);
    continue;
  }
  const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H, channels: C } = info;
  const alpha = (x, y) => data[(y * W + x) * C + C - 1];
  const solid = (x, y) => alpha(x, y) > 40;

  // The figure's top (the hair) and bottom (the feet).
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < H && top < 0; y++) for (let x = 0; x < W; x++) if (solid(x, y)) { top = y; break; }
  for (let y = H - 1; y >= 0 && bottom < 0; y--) for (let x = 0; x < W; x++) if (solid(x, y)) { bottom = y; break; }
  const tall = bottom - top;
  // The head's centre: the middle of the solid pixels in the band from the top to the chin
  // (about 12% of the height), weighted by row so the hair's sweep does not pull it aside.
  let sx = 0;
  let n = 0;
  for (let y = top; y < top + tall * 0.12; y++) {
    let x0 = -1;
    let x1 = -1;
    for (let x = 0; x < W; x++) if (solid(x, y)) { if (x0 < 0) x0 = x; x1 = x; }
    if (x0 >= 0) { sx += (x0 + x1) / 2; n++; }
  }
  const cx = n ? sx / n : W / 2;
  // Square crop: the head and the top of the shoulders, a little air above the hair.
  const side = Math.round(tall * 0.27);
  const left = Math.round(cx - side / 2);
  const up = Math.round(top - side * 0.08);
  const ext = { left: Math.max(0, -left), top: Math.max(0, -up), right: Math.max(0, left + side - W), bottom: Math.max(0, up + side - H) };
  await sharp(src)
    .extend({ ...ext, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extract({ left: left + ext.left, top: up + ext.top, width: side, height: side })
    .resize(SIZE, SIZE, { kernel: "lanczos3" })
    .webp({ quality: 88, alphaQuality: 95, effort: 6 })
    .toFile(join(OUT, `${name}.webp`));
  console.log(`WROTE portraits/${name}.webp (${side}px crop)`);
}
