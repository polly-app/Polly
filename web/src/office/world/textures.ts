// Small procedural textures drawn on a canvas, so the world needs no downloaded image files.

import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";
import { mulberry32 } from "./noise";

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!, w, h);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, alpha: number, seed: number, size = 2) {
  const r = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = r() > 0.5 ? `rgba(255,255,255,${alpha * r()})` : `rgba(0,0,0,${alpha * 1.3 * r()})`;
    ctx.fillRect(r() * w, r() * h, size, size);
  }
}

function blotches(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, alpha: number, seed: number) {
  const r = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const x = r() * w;
    const y = r() * h;
    const rad = 10 + r() * 50;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const a = alpha * r();
    g.addColorStop(0, r() > 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.6})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

/** Near-white grain multiplied over the terrain's vertex colours for close-up detail. */
export function groundDetailTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#f2f2f2";
    ctx.fillRect(0, 0, w, h);
    blotches(ctx, w, h, 60, 0.08, 5);
    speckle(ctx, w, h, 9000, 0.12, 6, 1.5);
  });
}

/** The same asphalt with no markings, for junction mouths (mapped in world metres, 9 m a tile). */
export function asphaltPlainTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#3d3f42";
    ctx.fillRect(0, 0, w, h);
    blotches(ctx, w, h, 40, 0.12, 9);
    speckle(ctx, w, h, 26000, 0.18, 10, 1.5);
  });
}

/** Two-lane asphalt; u runs across the road, v along it (one tile = one road width). */
export function asphaltTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#3d3f42";
    ctx.fillRect(0, 0, w, h);
    blotches(ctx, w, h, 40, 0.12, 9);
    speckle(ctx, w, h, 26000, 0.18, 10, 1.5);
    ctx.fillStyle = "rgba(236,236,230,0.85)";
    ctx.fillRect(16, 0, 9, h);
    ctx.fillRect(w - 25, 0, 9, h);
    ctx.fillStyle = "rgba(232,190,64,0.9)";
    ctx.fillRect(w / 2 - 5, 0, 10, h / 2);
  });
}

/** Concrete curb and sidewalk strip with expansion joints. */
export function sidewalkTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#bdb8ac";
    ctx.fillRect(0, 0, w, h);
    blotches(ctx, w, h, 25, 0.08, 12);
    speckle(ctx, w, h, 6000, 0.12, 13, 1.5);
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    for (let y = 0; y < h; y += h / 4) ctx.fillRect(0, y, w, 2);
  });
}

/** Large paving slabs for the office plaza. */
export function pavingTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    const r = mulberry32(21);
    const n = 4;
    const s = w / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const v = 196 + Math.round(r() * 18);
        ctx.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
        ctx.fillRect(i * s, j * s, s, s);
      }
    }
    blotches(ctx, w, h, 30, 0.06, 22);
    speckle(ctx, w, h, 12000, 0.1, 23, 1.5);
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    for (let i = 0; i <= n; i++) {
      ctx.fillRect(i * s - 1, 0, 2, h);
      ctx.fillRect(0, i * s - 1, w, 2);
    }
  });
}
