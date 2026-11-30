// Fake media files for one page's Chrome (design "Chrome"): a tonal WAV for the fake mic and a
// Y4M picture card for the fake camera, so each page's mic and camera differ. Chrome loops both.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

/** A 16-bit mono PCM WAV of two sine tones (`base` and 1.5 x `base` Hz), `seconds` long. */
export function toneWav(base = 440, seconds = 2, rate = 48_000): Buffer {
  const n = Math.round(seconds * rate);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const v = 0.25 * Math.sin(2 * Math.PI * base * t) + 0.2 * Math.sin(2 * Math.PI * base * 1.5 * t);
    data.writeInt16LE(Math.round(v * 32767), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** RGB (3 bytes a pixel) to one Y4M file of a single 4:2:0 frame (BT.601, full range). */
export function rgbToY4m(rgb: Buffer, width: number, height: number): Buffer {
  const y = Buffer.alloc(width * height);
  const cw = width >> 1;
  const ch = height >> 1;
  const u = Buffer.alloc(cw * ch);
  const v = Buffer.alloc(cw * ch);
  const clamp = (n: number) => (n < 0 ? 0 : n > 255 ? 255 : Math.round(n));
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const o = (j * width + i) * 3;
      y[j * width + i] = clamp(0.299 * rgb[o] + 0.587 * rgb[o + 1] + 0.114 * rgb[o + 2]);
    }
  }
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      const o = (j * 2 * width + i * 2) * 3;
      const r = rgb[o];
      const g = rgb[o + 1];
      const b = rgb[o + 2];
      u[j * cw + i] = clamp(128 - 0.168736 * r - 0.331264 * g + 0.5 * b);
      v[j * cw + i] = clamp(128 + 0.5 * r - 0.418688 * g - 0.081312 * b);
    }
  }
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\nFRAME\n`), y, u, v]);
}

const HUES = [210, 20, 140, 280, 50, 330, 180, 100];
const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A 640x480 camera card: a coloured background with the page's name, as Y4M. */
export async function cardY4m(label: string, index: number, width = 640, height = 480): Promise<Buffer> {
  const hue = HUES[index % HUES.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<rect width="100%" height="100%" fill="hsl(${hue},55%,40%)"/>
<circle cx="${width / 2}" cy="${height * 0.4}" r="${height * 0.18}" fill="hsl(${hue},60%,75%)"/>
<text x="50%" y="${height * 0.8}" font-family="Helvetica, Arial, sans-serif" font-size="44" fill="white" text-anchor="middle">${escapeXml(label)}</text>
</svg>`;
  const rgb = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer();
  return rgbToY4m(rgb, width, height);
}

/** Writes `<id>-tone.wav` and `<id>-card.y4m` into `dir`; returns their paths. */
export async function writePageMedia(dir: string, id: string, label: string, index: number): Promise<{ wav: string; y4m: string }> {
  const wav = join(dir, `${id}-tone.wav`);
  const y4m = join(dir, `${id}-card.y4m`);
  writeFileSync(wav, toneWav(440 * (1 + (index % 8) / 8)));
  writeFileSync(y4m, await cardY4m(label, index));
  return { wav, y4m };
}
