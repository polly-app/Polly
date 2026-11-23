// Makes Polly's pixel sprite for the notch: reads the app icon, cuts out its central mark, dithers
// it to a 48 px sprite on the brand palette and writes web/public/companion/parrot.png.
//   node scripts/companion/parrot.mjs
// Same input, same bytes: the dither is the ordered Bayer one in src/overlay/notch/dither.ts.
// The icon's mark is a visor, not a bird: a real parrot needs hand-drawn art (tasks.md, "Not in
// this plan"). This sprite is the stand-in the spec asks M2 to ship.

import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { brand } from "../../src/shared/brand.ts";
import { ditherRGBA } from "../../src/overlay/notch/dither.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SIZE = 48;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const palette = [brand.white, brand.lilac, brand.blue, brand.ink].map(rgb);

// The mark spans about x 44..212, y 72..186 of the 256 px icon. Crop a little wider.
const crop = { left: 40, top: 66, width: 176, height: 112 };

const { data, info } = await sharp(resolve(root, "public/brand/app-icon.png"))
  .extract(crop)
  .resize(SIZE, Math.round((SIZE * crop.height) / crop.width), { kernel: "lanczos3" })
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

// Keep the mark: pixels that are white or cyan, not the purple tile (hue 250..320 with colour).
for (let i = 0; i < data.length; i += 4) {
  const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const purple = b >= r && r > g + 12 && sat > 0.18; // blue-violet: red above green
  data[i + 3] = purple ? 0 : 255;
}

// Centre it on a SIZE x SIZE canvas.
const canvas = new Uint8ClampedArray(SIZE * SIZE * 4);
const top = Math.floor((SIZE - info.height) / 2);
canvas.set(data, top * SIZE * 4);

const out = ditherRGBA(canvas, SIZE, SIZE, palette, 48);
const dest = resolve(root, "public/companion/parrot.png");
await mkdir(dirname(dest), { recursive: true });
await sharp(Buffer.from(out.buffer), { raw: { width: SIZE, height: SIZE, channels: 4 } })
  .png({ compressionLevel: 9 })
  .toFile(dest);
console.log("wrote", dest);
