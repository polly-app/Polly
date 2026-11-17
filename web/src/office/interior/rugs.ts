// Rugs, drawn as what they are: one woven piece each, not a stack of flat coloured slabs.
//
// - Geometry: a 12-14 mm slab whose top is inset 2 cm from its footprint, so the sides slope down
//   to the floor like a rug's bound edge and catch the light softly instead of standing as a hard
//   cliff. UVs are metres across the floor (as the kit's), so the woven normal map keeps its scale.
// - Colour: drawn once per type and theme on a canvas: a heathered wool field with a slow,
//   blotchy tonal drift (no two square metres the same), a bound edge, a fine inner line and, on
//   the large rug, a wide tone-on-tone border with the line in the second rug colour.
// - Surface: the upholstery weave's normal map at its own scale, fully matte, little reflection.
//
// The material takes the same depth offset as the floor patches (DECAL_OFFSET), so its height
// above them decides the order at every viewing angle. Browser only (canvas); kept for the session.

import { lookKey } from "./building";
import { BufferGeometry, CanvasTexture, ClampToEdgeWrapping, Color, Float32BufferAttribute, MeshStandardMaterial, SRGBColorSpace } from "three";
import { mulberry32 } from "../world/noise";
import { DECAL_OFFSET } from "./FloorShade";
import { FURNITURE_SIZE } from "./furniture";
import { paletteFor } from "./palette";
import { onInteriorEnvMap, textureUrl, tilingTexture } from "./surfaces";
import type { Theme } from "./themes";
import type { FurnitureType } from "./types";

export type RugType = "rug" | "rugAlt" | "rugLarge";
export const RUG_TYPES: readonly RugType[] = ["rug", "rugAlt", "rugLarge"];
export const isRug = (t: FurnitureType): t is RugType => (RUG_TYPES as readonly string[]).includes(t);

/** How far the top of a rug is inset from its footprint: the slope of its bound edge. */
const BEVEL = 0.02;
/** Canvas pixels per metre of rug. */
const PX_PER_M = 200;
/** The weave's repeat in metres: the upholstery's, so both share one texture. */
const WEAVE_TILE = 0.35;

const geometries = new Map<RugType, BufferGeometry>();

/** A rug's slab: a top inset by BEVEL, four sloped sides to the floor. Centred, y = 0 on the floor. */
export function rugGeometry(type: RugType): BufferGeometry {
  let g = geometries.get(type);
  if (g) return g;
  const { w, d, h } = FURNITURE_SIZE[type];
  const X = w / 2;
  const Z = d / 2;
  const x = X - BEVEL;
  const z = Z - BEVEL;
  // [x, y, z] corners: top (inset), bottom (footprint).
  const t = [[-x, h, -z], [x, h, -z], [x, h, z], [-x, h, z]];
  const b = [[-X, 0, -Z], [X, 0, -Z], [X, 0, Z], [-X, 0, Z]];
  const pos: number[] = [];
  const quad = (p: number[][]) => {
    // Two triangles, counter-clockwise seen from outside (p in order round the face).
    for (const i of [0, 1, 2, 0, 2, 3]) pos.push(...p[i]);
  };
  quad([t[3], t[2], t[1], t[0]]); // top, facing up
  quad([b[0], t[0], t[1], b[1]]); // back (-z)
  quad([b[1], t[1], t[2], b[2]]); // right (+x)
  quad([b[2], t[2], t[3], b[3]]); // front (+z)
  quad([b[3], t[3], t[0], b[0]]); // left (-x)
  g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  const uv: number[] = [];
  for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] + X, Z - pos[i + 2]);
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  geometries.set(type, g);
  return g;
}

/** The colour with its lightness moved by `dl` (-1 to 1) and its saturation scaled by `ds`. */
const shade = (c: Color, dl: number, ds = 1) => {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return new Color().setHSL(hsl.h, Math.min(hsl.s * ds, 1), Math.min(Math.max(hsl.l + dl, 0), 1));
};
const css = (c: Color, a = 1) => `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${a})`;

/** The design of a rug: its field, and the bands drawn in from its edge (metres, colour). */
function design(type: RugType, theme: Theme): { field: Color; bands: { inset: number; width: number; color: Color }[] } {
  const p = paletteFor(theme);
  // The palette colours are sRGB-authored: the canvas wants them as they are.
  const rug = p.rug.clone().convertLinearToSRGB();
  const alt = p.rugAlt.clone().convertLinearToSRGB();
  if (type === "rugLarge")
    return {
      field: rug,
      bands: [
        { inset: 0, width: 0.2, color: shade(rug, -0.08) },
        { inset: 0.27, width: 0.012, color: alt },
      ],
    };
  const field = type === "rug" ? rug : alt;
  return { field, bands: [{ inset: 0.1, width: 0.015, color: shade(field, -0.07) }] };
}

/** The rug's colour map: wool field, tonal drift, border bands and the bound edge. */
function drawRug(type: RugType, theme: Theme): HTMLCanvasElement {
  const { w, d } = FURNITURE_SIZE[type];
  const W = Math.round(w * PX_PER_M);
  const H = Math.round(d * PX_PER_M);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const rand = mulberry32(type === "rug" ? 71 : type === "rugAlt" ? 73 : 79);
  const { field, bands } = design(type, theme);
  const m = (v: number) => v * PX_PER_M;

  ctx.fillStyle = css(field);
  ctx.fillRect(0, 0, W, H);
  for (const band of bands) {
    ctx.strokeStyle = css(band.color);
    ctx.lineWidth = m(band.width);
    const o = m(band.inset + band.width / 2);
    ctx.strokeRect(o, o, W - 2 * o, H - 2 * o);
  }

  // Tonal drift: soft blotches a little lighter or darker, as wool dyed in lots does.
  for (let k = 0; k < Math.round(w * d * 14); k++) {
    const cx = rand() * W;
    const cy = rand() * H;
    const r = m(0.15 + rand() * 0.45);
    const light = rand() < 0.5;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, light ? "rgba(255, 255, 255, 0.05)" : "rgba(0, 0, 0, 0.06)");
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  }

  // Heather: every tuft its own shade, a few lighter and darker fibres.
  const img = ctx.getImageData(0, 0, W, H);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const n = (rand() - 0.5) * 0.12 + (rand() < 0.04 ? (rand() - 0.5) * 0.3 : 0);
    const f = 1 + n;
    px[i] = Math.min(255, px[i] * f);
    px[i + 1] = Math.min(255, px[i + 1] * f);
    px[i + 2] = Math.min(255, px[i + 2] * f);
  }
  ctx.putImageData(img, 0, 0);

  // The bound edge: a darker binding tape round the rug, its outer few millimetres in shade.
  ctx.strokeStyle = css(shade(field, -0.09));
  ctx.lineWidth = m(0.03);
  ctx.strokeRect(m(0.015), m(0.015), W - m(0.03), H - m(0.03));
  return canvas;
}

const materials = new Map<string, MeshStandardMaterial>();

/** The material of a rug type in a theme: built on first use, kept for the session. */
export function rugMaterial(type: RugType, theme: Theme): MeshStandardMaterial {
  const key = `${type}:${lookKey(theme)}`;
  let m = materials.get(key);
  if (m) return m;
  const { w, d } = FURNITURE_SIZE[type];
  const map = new CanvasTexture(drawRug(type, theme));
  map.colorSpace = SRGBColorSpace;
  // UVs are metres across the rug: one canvas covers it once, and its edge colour runs down the sides.
  map.wrapS = ClampToEdgeWrapping;
  map.wrapT = ClampToEdgeWrapping;
  map.repeat.set(1 / w, 1 / d);
  map.anisotropy = 8;
  m = new MeshStandardMaterial({
    map,
    normalMap: tilingTexture(textureUrl("fabric_weave", "nor", "webp"), WEAVE_TILE, false),
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0.2,
  });
  m.normalScale.set(1.1, 1.1);
  m.polygonOffset = true;
  m.polygonOffsetFactor = DECAL_OFFSET.factor;
  m.polygonOffsetUnits = DECAL_OFFSET.units;
  const mat = m;
  onInteriorEnvMap((t) => {
    mat.envMap = t;
    mat.needsUpdate = true;
  });
  materials.set(key, m);
  return m;
}
