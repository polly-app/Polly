// Floor finishes, built once per theme and kept for the session: honed Carrara for the lobby,
// carpet tiles for the office floors, herringbone oak for the CEO office, polished concrete for the
// Amenity floor and the office kitchens, oak planks and terrazzo for zone patches. Scanned
// finishes use CC0 maps (KTX2, see interiorTextures.ts); a finish without its maps falls back to
// one drawn on a canvas. The floor caps' UVs are their HQ-local metres, so each texture repeats
// every `tile` metres.
//
// Small seeded variations (tile tone, plank length) keep a large drawn floor from looking printed.

import { CanvasTexture, Color, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from "three";
import { mulberry32 } from "../world/noise";
import { paletteFor } from "./palette";
import { AMENITY_LEVEL, CEO_LEVEL } from "./specialFloors";
import { onInteriorEnvMap, textureUrl, tilingTexture } from "./surfaces";
import type { Theme } from "./themes";

/** The floor finishes: the base cap of each floor and the zone patches laid over it. */
export type FloorFinish = "stone" | "carpet" | "wood" | "terrazzo" | "planks" | "concrete" | "carpetDrawn";

/** Metres covered by one repeat of the texture. */
const TILE_M = 4.8;
const RES = 512;

export const finishFor = (level: number): FloorFinish =>
  level === 0 ? "stone" : level === AMENITY_LEVEL ? "concrete" : level === CEO_LEVEL ? "wood" : "carpet";

/**
 * Photographed finishes (Poly Haven and ambientCG, CC0), the metres one repeat covers, how bright
 * the scan is drawn (the scans are bright; the interior lights would make them glare), and the
 * finish: `roughness` multiplies the roughness map of the glossy finishes (stone, terrazzo,
 * concrete), and is the roughness itself of the satin ones (wood), which take no roughness map.
 */
type Scan = { name: string; tile: number; roughness: number; env: number; glossy: boolean; ext?: "webp"; tint: number; halloween: number };
export const SCANNED: Record<Exclude<FloorFinish, "carpetDrawn">, Scan> = {
  // The lobby: polished Carrara (ambientCG Marble012), large-format: about 0.13 (map mean 0.07).
  stone: { name: "marble_carrara", tile: 3.2, roughness: 1.8, env: 0.8, glossy: true, ext: "webp", tint: 0.8, halloween: 0.3 },
  // Satin oak: a soft sheen, not the wet glare of the scan's own roughness map.
  wood: { name: "herringbone_parquet", tile: 1.8, roughness: 0.5, env: 0.55, glossy: false, tint: 0.85, halloween: 0.35 },
  // Polished terrazzo: about 0.26 (map mean 0.22).
  terrazzo: { name: "terrazzo_white", tile: 0.8, roughness: 1.2, env: 0.7, glossy: true, ext: "webp", tint: 0.74, halloween: 0.3 },
  carpet: { name: "carpet_loop", tile: 1.2, roughness: 1, env: 0.25, glossy: false, ext: "webp", tint: 1.0, halloween: 0.45 },
  planks: { name: "oak_planks", tile: 2.0, roughness: 0.5, env: 0.55, glossy: false, ext: "webp", tint: 0.92, halloween: 0.35 },
  // Polished concrete: about 0.3 (map mean 0.54), lifted to a light warm grey (the Amenity floor,
  // the office kitchens).
  concrete: { name: "concrete_polished", tile: 2.4, roughness: 0.55, env: 0.75, glossy: true, ext: "webp", tint: 2.1, halloween: 0.5 },
};

const css = (c: Color) => `#${c.getHexString()}`;
/** The colour with its lightness moved by `dl` (-1 to 1). */
const shade = (c: Color, dl: number) => {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return new Color().setHSL(hsl.h, hsl.s, Math.min(Math.max(hsl.l + dl, 0), 1));
};

function draw(finish: FloorFinish, theme: Theme): HTMLCanvasElement {
  const p = paletteFor(theme);
  const canvas = document.createElement("canvas");
  canvas.width = RES;
  canvas.height = RES;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const rand = mulberry32(finish === "stone" ? 11 : finish === "carpetDrawn" ? 23 : 37);
  const px = RES / TILE_M;

  if (finish === "stone") {
    // 1.2 m tiles, each a slightly different tone, with fine veins and a thin grout line.
    const n = Math.round(TILE_M / 1.2);
    const s = RES / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        ctx.fillStyle = css(shade(p.floorStone, (rand() - 0.5) * 0.04));
        ctx.fillRect(i * s, j * s, s, s);
        ctx.strokeStyle = css(shade(p.floorStone, -0.05));
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 1;
        for (let v = 0; v < 2; v++) {
          ctx.beginPath();
          let x = i * s + rand() * s;
          let y = j * s;
          ctx.moveTo(x, y);
          while (y < (j + 1) * s) {
            y += 6 + rand() * 10;
            x += (rand() - 0.5) * 8;
            ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    ctx.strokeStyle = css(shade(p.floorStone, -0.12));
    ctx.lineWidth = 1.5;
    for (let k = 0; k <= n; k++) {
      ctx.beginPath();
      ctx.moveTo(k * s, 0);
      ctx.lineTo(k * s, RES);
      ctx.moveTo(0, k * s);
      ctx.lineTo(RES, k * s);
      ctx.stroke();
    }
  } else if (finish === "carpetDrawn") {
    // 0.6 m carpet tiles laid quarter-turned: a faint stripe that changes direction tile by tile.
    const n = Math.round(TILE_M / 0.6);
    const s = RES / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const base = shade(p.floor, (rand() - 0.5) * 0.025);
        ctx.fillStyle = css(base);
        ctx.fillRect(i * s, j * s, s, s);
        ctx.fillStyle = css(shade(base, -0.03));
        const across = (i + j) % 2 === 0;
        for (let k = 1; k < 8; k += 2) {
          if (across) ctx.fillRect(i * s, j * s + (k * s) / 8, s, s / 16);
          else ctx.fillRect(i * s + (k * s) / 8, j * s, s / 16, s);
        }
      }
    // Speckle, so it reads as fibre up close.
    for (let k = 0; k < 9000; k++) {
      ctx.fillStyle = css(shade(p.floor, (rand() - 0.5) * 0.12));
      ctx.fillRect(rand() * RES, rand() * RES, 1, 1);
    }
  } else {
    // Oak planks 0.2 m wide, random lengths, staggered joints and a soft grain.
    const w = 0.2 * px;
    const rows = Math.round(RES / w);
    for (let r = 0; r < rows; r++) {
      let x = -rand() * 1.2 * px;
      while (x < RES) {
        const len = (0.9 + rand() * 1.1) * px;
        const tone = shade(p.wood, (rand() - 0.5) * 0.08);
        ctx.fillStyle = css(tone);
        ctx.fillRect(x, r * w, len, w);
        ctx.strokeStyle = css(shade(tone, -0.04));
        ctx.globalAlpha = 0.5;
        for (let g = 0; g < 3; g++) {
          const y = r * w + 3 + rand() * (w - 6);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.bezierCurveTo(x + len / 3, y + (rand() - 0.5) * 4, x + (2 * len) / 3, y + (rand() - 0.5) * 4, x + len, y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = css(shade(p.wood, -0.14));
        ctx.fillRect(x, r * w, 1.5, w);
        x += len;
      }
      ctx.fillStyle = css(shade(p.wood, -0.12));
      ctx.fillRect(0, r * w, RES, 1);
    }
  }
  return canvas;
}

const materials = new Map<string, MeshStandardMaterial>();

/** The floor material of a finish in a theme: built on first use, kept for the session. */
export function floorMaterial(finish: FloorFinish, theme: Theme): MeshStandardMaterial {
  const key = `${finish}:${theme}`;
  let m = materials.get(key);
  const scanned = finish === "carpetDrawn" ? undefined : SCANNED[finish];
  if (!m && finish === "carpet" && typeof document !== "undefined") {
    // Carpet tiles: the drawn quarter-turned tile pattern in the palette's warm grey, with the
    // scanned loop pile as its normal map, so it reads as fibre up close.
    const map = new CanvasTexture(draw("carpetDrawn", theme));
    map.colorSpace = SRGBColorSpace;
    map.wrapS = RepeatWrapping;
    map.wrapT = RepeatWrapping;
    map.repeat.set(1 / TILE_M, 1 / TILE_M);
    map.anisotropy = 8;
    m = new MeshStandardMaterial({ map, roughness: 1, metalness: 0, envMapIntensity: 0.25 });
    m.normalMap = tilingTexture(textureUrl(SCANNED.carpet.name, "nor", "webp"), SCANNED.carpet.tile, false);
    m.normalScale.set(0.8, 0.8);
    const mat = m;
    onInteriorEnvMap((t) => {
      mat.envMap = t;
      mat.needsUpdate = true;
    });
    materials.set(key, m);
  } else if (!m && scanned && typeof document !== "undefined") {
    const glossy = scanned.glossy;
    m = new MeshStandardMaterial({
      map: tilingTexture(textureUrl(scanned.name, "diff", scanned.ext), scanned.tile, true),
      normalMap: tilingTexture(textureUrl(scanned.name, "nor", scanned.ext), scanned.tile, false),
      // Wood is satin: its scanned roughness reads as a wet glare under the key light.
      roughnessMap: glossy ? tilingTexture(textureUrl(scanned.name, "rough", scanned.ext), scanned.tile, false) : null,
      roughness: scanned.roughness,
      metalness: 0,
      envMapIntensity: scanned.env,
    });
    if (theme === "halloween") m.color.setScalar(scanned.halloween);
    // The parquet scan is a saturated orange oak: drawn as a calmer, darker smoked oak.
    else if (finish === "wood") m.color.setRGB(0.66, 0.6, 0.55);
    // A touch warm, so the white Carrara sits with the oak and the terrazzo walkway.
    else if (finish === "stone") m.color.setRGB(0.84, 0.8, 0.75);
    else m.color.setScalar(scanned.tint);
    const mat = m;
    onInteriorEnvMap((t) => {
      mat.envMap = t;
      mat.needsUpdate = true;
    });
    materials.set(key, m);
  }
  if (!m) {
    const map = new CanvasTexture(draw(finish === "terrazzo" || finish === "concrete" ? "stone" : finish === "carpet" ? "carpetDrawn" : finish === "planks" ? "wood" : finish, theme));
    map.colorSpace = SRGBColorSpace;
    map.wrapS = RepeatWrapping;
    map.wrapT = RepeatWrapping;
    map.repeat.set(1 / TILE_M, 1 / TILE_M);
    map.anisotropy = 8;
    m = new MeshStandardMaterial({
      map,
      roughness: finish === "stone" || finish === "concrete" ? 0.45 : finish === "wood" || finish === "planks" ? 0.6 : 0.95,
      metalness: 0,
    });
    materials.set(key, m);
  }
  return m;
}

const patchMaterials = new Map<string, MeshStandardMaterial>();

/**
 * The material of a floor patch laid over the cap: the finish's material, pulled toward the camera
 * in the depth test so it never fights with the cap under it.
 */
export function patchMaterial(finish: FloorFinish, theme: Theme): MeshStandardMaterial {
  const key = `${finish}:${theme}`;
  let m = patchMaterials.get(key);
  if (!m) {
    m = floorMaterial(finish, theme).clone();
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
    const mat = m;
    onInteriorEnvMap((t) => {
      mat.envMap = t;
      mat.needsUpdate = true;
    });
    patchMaterials.set(key, m);
  }
  return m;
}
