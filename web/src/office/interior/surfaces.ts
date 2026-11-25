// Physical surfaces of the interior: what the furniture and the shell are made of. Each surface is
// one PBR material per theme, built on first use and kept for the session: oak and walnut veneer,
// marble, white lacquer, a matte white table top, brushed steel, black powder-coated steel, brass,
// woven fabric, leather, ceramic, leaves, slatted oak panels and polished concrete. Textured
// surfaces take CC0 maps (Poly Haven, ambientCG) from `public/textures/interior/`, as KTX2 (see
// interiorTextures.ts); every material also gets the room environment map once it exists (see
// InteriorEnvironment.tsx), so wood, metal and stone pick up soft reflections instead of looking flat.
//
// Matte and gloss are set apart on purpose, as in an architectural render: walls, ceilings and
// fabric are fully matte; wood is satin; lacquer, the white table tops, marble and ceramic are low
// roughness with clear environment reflections; metals are metallic with strong reflections.
// Roughness maps multiply `roughness`, so the values below are scaled to each map's mean (noted).
//
// Geometry drawn with these materials carries UVs in metres (see `boxUV`), so a texture's
// `repeat` is simply one over the size of one tile in metres. Maps read UV channel 0, so a baked
// light map or AO map on a second UV set can be added to any of these materials.

import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  MeshStandardMaterial,
  RepeatWrapping,
  type Texture,
  Vector3,
} from "three";
import { interiorTexture } from "./interiorTextures";
import { paletteFor, type Palette } from "./palette";
import type { Theme } from "./themes";

export type Surface =
  | "oak"
  | "walnut"
  | "lacquer"
  | "whiteTop"
  | "stone"
  | "metal"
  | "powder"
  | "brass"
  | "fabric"
  | "leather"
  | "ceramic"
  | "leaf"
  | "painted"
  | "glow"
  | "plaster"
  | "slats"
  | "concrete"
  | "glass"
  | "lampGlow"
  | "neon";

/** Every surface, for the prewarm (each one's shader program is compiled before anyone walks in). */
export const SURFACES: readonly Surface[] = [
  "oak",
  "walnut",
  "lacquer",
  "whiteTop",
  "stone",
  "metal",
  "powder",
  "brass",
  "fabric",
  "leather",
  "ceramic",
  "leaf",
  "painted",
  "glow",
  "plaster",
  "slats",
  "concrete",
  "glass",
  "lampGlow",
  "neon",
];

type MapSet = { diff?: string; nor?: string; rough?: string; tile: number; ext?: "jpg" | "webp" };

/** Texture maps per surface, and the size in metres of one repeat. */
export const SURFACE_MAPS: Partial<Record<Surface, MapSet>> = {
  oak: { diff: "oak_veneer_01", nor: "oak_veneer_01", rough: "oak_veneer_01", tile: 1.2 },
  walnut: { diff: "walnut_veneer", nor: "walnut_veneer", rough: "walnut_veneer", tile: 1.2 },
  stone: { diff: "marble_01", nor: "marble_01", rough: "marble_01", tile: 1.6 },
  fabric: { diff: "fabric_weave", nor: "fabric_weave", rough: "fabric_weave", tile: 0.35, ext: "webp" },
  leather: { diff: "leather", nor: "leather", rough: "leather", tile: 0.6, ext: "webp" },
  plaster: { diff: "plaster_grey_04", nor: "plaster_grey_04", rough: "plaster_grey_04", tile: 2.5 },
  // 16 slats per repeat: a 44 mm pitch.
  slats: { diff: "slats_oak", nor: "slats_oak", rough: "slats_oak", tile: 0.704, ext: "webp" },
  concrete: { diff: "concrete_polished", nor: "concrete_polished", rough: "concrete_polished", tile: 2.0, ext: "webp" },
};

/**
 * Colour maps made neutral by the texture pipeline (grey, linear mean 0.5) so the palette colour
 * tints them: the material's colour is doubled to keep the palette colour as the mean.
 */
const COLOR_GAIN: Partial<Record<Surface, number>> = { fabric: 2, leather: 2 };

const base = (import.meta.env?.BASE_URL ?? "./").replace(/\/?$/, "/");
export const textureUrl = (name: string, map: "diff" | "nor" | "rough", ext: "jpg" | "webp" = "jpg") => `${base}textures/interior/${name}_${map}.${ext}`;

const textures = new Map<string, Texture>();

/**
 * A tiling texture, loaded once and shared: its KTX2 version when there is one (see
 * interiorTextures.ts), else the image at `url`. Null in Node (tests).
 */
export function tilingTexture(url: string, tile: number, color: boolean): Texture | null {
  if (typeof document === "undefined") return null;
  const key = `${url}|${tile}`;
  let t = textures.get(key);
  if (!t) {
    t = interiorTexture(url, color);
    t.wrapS = RepeatWrapping;
    t.wrapT = RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile);
    t.anisotropy = 8;
    textures.set(key, t);
  }
  return t;
}

/** Whether a surface takes its colour from the vertices (the palette) or only from its map. */
export const TINTED: ReadonlySet<Surface> = new Set(["fabric", "leather", "ceramic", "leaf", "painted", "metal", "powder", "lacquer", "plaster", "brass", "glass", "lampGlow", "neon"]);

/** The matte white of the table tops (a satin laminate): a fixed finish, like a veneer's map. */
const WHITE_TOP = new Color("#dddbd5");

function build(theme: Theme, s: Surface): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: TINTED.has(s), roughness: 0.8, metalness: 0 });
  const maps = SURFACE_MAPS[s];
  if (maps) {
    if (maps.diff) m.map = tilingTexture(textureUrl(maps.diff, "diff", maps.ext), maps.tile, true);
    if (maps.nor) m.normalMap = tilingTexture(textureUrl(maps.nor, "nor", maps.ext), maps.tile, false);
    if (maps.rough) m.roughnessMap = tilingTexture(textureUrl(maps.rough, "rough", maps.ext), maps.tile, false);
  }
  switch (s) {
    case "oak":
      // Satin lacquered veneer: about 0.45 (map mean 0.53).
      m.roughness = 0.85;
      m.envMapIntensity = 0.9;
      break;
    case "walnut":
      // Satin: about 0.46 (map mean 0.58).
      m.roughness = 0.8;
      m.envMapIntensity = 0.9;
      break;
    case "stone":
      // Polished marble counters: about 0.23 (map mean 0.51).
      m.roughness = 0.45;
      m.envMapIntensity = 1;
      break;
    case "lacquer":
      // High-gloss white lacquer cabinets.
      m.roughness = 0.18;
      m.envMapIntensity = 1;
      break;
    case "whiteTop":
      // A satin white laminate: matte at a glance, with a soft sheen of the lights and windows.
      m.color.copy(WHITE_TOP);
      m.roughness = 0.26;
      m.envMapIntensity = 1;
      break;
    case "metal":
      // Brushed steel: fully metallic, the colour is its reflectance.
      m.metalness = 1;
      m.roughness = 0.32;
      m.envMapIntensity = 1;
      break;
    case "powder":
      // Black powder-coated steel (desk frames, plinths, shelving): a satin paint, not a metal.
      m.roughness = 0.5;
      m.envMapIntensity = 0.8;
      break;
    case "brass":
      m.metalness = 1;
      m.roughness = 0.25;
      m.envMapIntensity = 1.2;
      break;
    case "fabric":
      // Matte woven upholstery: about 0.73 from the map alone.
      m.roughness = 1;
      m.envMapIntensity = 0.3;
      if (m.normalMap) m.normalScale.set(0.8, 0.8);
      break;
    case "leather":
      // Soft aniline leather: about 0.5 (map mean 0.62).
      m.roughness = 0.8;
      m.envMapIntensity = 0.7;
      if (m.normalMap) m.normalScale.set(0.6, 0.6);
      break;
    case "ceramic":
      m.roughness = 0.3;
      m.envMapIntensity = 1;
      break;
    case "leaf":
      m.roughness = 0.55;
      break;
    case "glow":
      m.emissive = new Color(1, 1, 1);
      m.emissiveIntensity = 1;
      m.toneMapped = false;
      m.vertexColors = true;
      break;
    case "plaster":
      // Matte walls: about 0.83 from the map, with little reflection.
      m.roughness = 1;
      m.envMapIntensity = 0.3;
      break;
    case "slats":
      // Satin oak slats (about 0.45) on black felt (about 0.9).
      m.roughness = 0.9;
      m.envMapIntensity = 0.6;
      break;
    case "concrete":
      // Polished concrete: about 0.27 (map mean 0.54), the scan lifted to a light warm grey.
      m.roughness = 0.5;
      m.envMapIntensity = 0.9;
      m.color.setRGB(1.55, 1.52, 1.5);
      break;
    case "painted":
      m.roughness = 0.75;
      break;
    case "lampGlow":
      // A lit lamp shade or light strip: warm light of its own, no live light (the bake or
      // nothing carries what it casts).
      m.roughness = 0.9;
      m.emissiveIntensity = 1.1;
      m.toneMapped = false;
      break;
    case "neon":
      // An LED strip in a colour of its own (the palette's `neon`): no live light.
      m.roughness = 0.6;
      m.emissiveIntensity = 1.6;
      m.toneMapped = false;
      break;
    case "glass":
      // Clear glass: mostly reflection. No transmission pass, so it stays cheap.
      m.transparent = true;
      m.opacity = 0.18;
      m.roughness = 0.05;
      m.envMapIntensity = 1.4;
      m.depthWrite = false;
      break;
  }
  const gain = COLOR_GAIN[s];
  if (gain) m.color.multiplyScalar(gain);
  // Halloween: the same materials, darker, so the shell and the pumpkins carry the mood. The white
  // tops become a charcoal laminate: pale grey would glow against the purple.
  if (theme === "halloween" && !TINTED.has(s)) m.color.multiplyScalar(s === "whiteTop" ? 0.12 : 0.45);
  if (s === "glow") m.emissive.copy(paletteFor(theme).screen);
  if (s === "lampGlow") m.emissive.copy(paletteFor(theme).lamp);
  if (s === "neon") m.emissive.copy(paletteFor(theme).neon);
  return m;
}

const materials = new Map<string, MeshStandardMaterial>();
let envMap: Texture | null = null;

/** The material of a surface in a theme. One per (theme, surface), kept for the session. */
export function surfaceMaterial(theme: Theme, s: Surface): MeshStandardMaterial {
  const key = `${theme}:${s}`;
  let m = materials.get(key);
  if (!m) {
    m = build(theme, s);
    if (envMap) m.envMap = envMap;
    materials.set(key, m);
  }
  return m;
}

const envListeners = new Set<(t: Texture | null) => void>();

/** Gives every interior material (built now or later) the room environment map. */
export function setInteriorEnvMap(t: Texture | null): void {
  envMap = t;
  for (const m of materials.values()) {
    m.envMap = t;
    m.needsUpdate = true;
  }
  envListeners.forEach((l) => l(t));
}

/** Calls back with the environment map now and on every change; returns the unsubscribe. */
export function onInteriorEnvMap(l: (t: Texture | null) => void): () => void {
  envListeners.add(l);
  l(envMap);
  return () => void envListeners.delete(l);
}

/** The surface each palette role is made of, for the kit's builders. */
export function surfaceOfRole(p: Palette): Map<Color, Surface> {
  const m = new Map<Color, Surface>();
  const set = (c: Color, s: Surface) => m.set(c, s);
  set(p.deskTop, "oak");
  set(p.tableTop, "whiteTop");
  set(p.wood, "oak");
  set(p.reception, "slats");
  set(p.cabinet, "walnut");
  set(p.counter, "lacquer");
  set(p.floorStone, "stone");
  set(p.deskLeg, "powder");
  set(p.metal, "powder");
  set(p.monitor, "powder");
  set(p.doorLeaf, "metal");
  set(p.liftTrim, "brass");
  set(p.chair, "leather");
  set(p.sofa, "fabric");
  set(p.sofaAlt, "fabric");
  set(p.booth, "fabric");
  set(p.felt, "fabric");
  set(p.rug, "fabric");
  set(p.rugAlt, "fabric");
  set(p.pot, "ceramic");
  set(p.leaf, "leaf");
  set(p.screen, "glow");
  set(p.book, "painted");
  set(p.pumpkin, "painted");
  set(p.pumpkinStem, "painted");
  set(p.glass, "glass");
  set(p.lamp, "lampGlow");
  set(p.chessLight, "lacquer");
  set(p.chessDark, "lacquer");
  set(p.dartBlack, "fabric");
  set(p.dartCream, "fabric");
  set(p.dartRed, "fabric");
  set(p.dartGreen, "fabric");
  set(p.laneMaple, "lacquer");
  set(p.lanePine, "lacquer");
  set(p.laneDeck, "lacquer");
  set(p.laneMark, "lacquer");
  set(p.laneGutter, "powder");
  set(p.curtain, "fabric");
  set(p.ballPurple, "lacquer");
  set(p.ballBlue, "lacquer");
  set(p.ballLime, "lacquer");
  set(p.ballYellow, "lacquer");
  set(p.ballLilac, "lacquer");
  set(p.neon, "neon");
  return m;
}

const _n = new Vector3();

/**
 * Replaces a geometry's UVs with a box projection in metres: each triangle takes the two
 * coordinates across its main normal axis. Wood grain then runs along a piece's length and keeps
 * its scale whatever the size of the piece. The geometry must be non-indexed.
 */
export function boxUV(g: BufferGeometry): BufferGeometry {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 3) {
    // One axis per triangle, from its first normal, so a face never smears across two projections.
    _n.fromBufferAttribute(nor, i);
    const ax = Math.abs(_n.x);
    const ay = Math.abs(_n.y);
    const az = Math.abs(_n.z);
    for (let k = i; k < i + 3 && k < pos.count; k++) {
      const x = pos.getX(k);
      const y = pos.getY(k);
      const z = pos.getZ(k);
      const [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
      uv[k * 2] = u;
      uv[k * 2 + 1] = v;
    }
  }
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  return g;
}

const solids = new Map<string, MeshStandardMaterial>();

/**
 * A surface's material with one solid colour instead of vertex colours, for models (which carry
 * no vertex colours): velvet in the sofa colour, brass, aluminium. One per (theme, surface, colour).
 */
export function solidSurface(theme: Theme, s: Surface, color: Color): MeshStandardMaterial {
  const key = `${theme}:${s}:${color.getHexString()}`;
  let m = solids.get(key);
  if (!m) {
    m = surfaceMaterial(theme, s).clone();
    m.vertexColors = false;
    m.color.copy(color).multiplyScalar(COLOR_GAIN[s] ?? 1);
    if (envMap) m.envMap = envMap;
    const mat = m;
    envListeners.add((t) => {
      mat.envMap = t;
      mat.needsUpdate = true;
    });
    solids.set(key, m);
  }
  return m;
}
