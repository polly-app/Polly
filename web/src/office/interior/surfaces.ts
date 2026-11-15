// Physical surfaces of the interior: what the furniture and the shell are made of. Each surface is
// one PBR material per theme, built on first use and kept for the session: oak and walnut veneer,
// marble, white lacquer, brushed metal, brass, woven fabric, ceramic, leaves. Textured surfaces
// take Poly Haven maps (CC0) from `public/textures/interior/`; every material also gets the room
// environment map once it exists (see InteriorEnvironment.tsx), so wood, metal and stone pick up
// soft reflections instead of looking flat.
//
// Geometry drawn with these materials carries UVs in metres (see `boxUV`), so a texture's
// `repeat` is simply one over the size of one tile in metres.

import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
} from "three";
import { paletteFor, type Palette } from "./palette";
import type { Theme } from "./themes";

export type Surface =
  | "oak"
  | "walnut"
  | "lacquer"
  | "stone"
  | "metal"
  | "brass"
  | "fabric"
  | "ceramic"
  | "leaf"
  | "painted"
  | "glow"
  | "plaster"
  | "glass";

type MapSet = { diff?: string; nor?: string; rough?: string; tile: number };

/** Texture maps per surface, and the size in metres of one repeat. */
const MAPS: Partial<Record<Surface, MapSet>> = {
  oak: { diff: "oak_veneer_01", nor: "oak_veneer_01", rough: "oak_veneer_01", tile: 1.2 },
  walnut: { diff: "walnut_veneer", nor: "walnut_veneer", rough: "walnut_veneer", tile: 1.2 },
  stone: { diff: "marble_01", nor: "marble_01", rough: "marble_01", tile: 1.6 },
  fabric: { nor: "fabric_pattern_07", rough: "fabric_pattern_07", tile: 0.45 },
  plaster: { diff: "plaster_grey_04", nor: "plaster_grey_04", rough: "plaster_grey_04", tile: 2.5 },
};

const base = (import.meta.env?.BASE_URL ?? "./").replace(/\/?$/, "/");
export const textureUrl = (name: string, map: "diff" | "nor" | "rough", ext: "jpg" | "webp" = "jpg") => `${base}textures/interior/${name}_${map}.${ext}`;

const loader = typeof document === "undefined" ? null : new TextureLoader();
const textures = new Map<string, Texture>();

/** A tiling texture, loaded once and shared. Null in Node (tests). */
export function tilingTexture(url: string, tile: number, color: boolean): Texture | null {
  if (!loader) return null;
  const key = `${url}|${tile}`;
  let t = textures.get(key);
  if (!t) {
    t = loader.load(url);
    t.wrapS = RepeatWrapping;
    t.wrapT = RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile);
    t.anisotropy = 8;
    if (color) t.colorSpace = SRGBColorSpace;
    textures.set(key, t);
  }
  return t;
}

/** Whether a surface takes its colour from the vertices (fabric, ceramic) or only from its map. */
export const TINTED: ReadonlySet<Surface> = new Set(["fabric", "ceramic", "leaf", "painted", "metal", "lacquer", "plaster", "brass", "glass"]);

function build(theme: Theme, s: Surface): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: TINTED.has(s), roughness: 0.8, metalness: 0 });
  const maps = MAPS[s];
  if (maps) {
    if (maps.diff) m.map = tilingTexture(textureUrl(maps.diff, "diff"), maps.tile, true);
    if (maps.nor) m.normalMap = tilingTexture(textureUrl(maps.nor, "nor"), maps.tile, false);
    if (maps.rough) m.roughnessMap = tilingTexture(textureUrl(maps.rough, "rough"), maps.tile, false);
  }
  switch (s) {
    case "oak":
    case "walnut":
      m.roughness = 1; // the map holds it; a satin finish
      m.envMapIntensity = 0.7;
      break;
    case "stone":
      m.roughness = 0.6;
      m.envMapIntensity = 1;
      break;
    case "lacquer":
      m.roughness = 0.3;
      m.envMapIntensity = 0.8;
      break;
    case "metal":
      m.metalness = 0.7;
      m.roughness = 0.38;
      break;
    case "brass":
      m.metalness = 0.9;
      m.roughness = 0.3;
      break;
    case "fabric":
      m.roughness = 1;
      m.envMapIntensity = 0.25;
      if (m.normalMap) m.normalScale.set(0.6, 0.6);
      break;
    case "ceramic":
      m.roughness = 0.35;
      break;
    case "leaf":
      m.roughness = 0.6;
      break;
    case "glow":
      m.emissive = new Color(1, 1, 1);
      m.emissiveIntensity = 1;
      m.toneMapped = false;
      m.vertexColors = true;
      break;
    case "plaster":
      m.roughness = 1;
      m.envMapIntensity = 0.3;
      break;
    case "painted":
      m.roughness = 0.7;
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
  // Halloween: the same materials, darker, so the shell and the pumpkins carry the mood.
  if (theme === "halloween" && !TINTED.has(s)) m.color.setScalar(0.45);
  if (s === "glow") m.emissive.copy(paletteFor(theme).screen);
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
  set(p.tableTop, "oak");
  set(p.wood, "oak");
  set(p.reception, "walnut");
  set(p.cabinet, "walnut");
  set(p.counter, "lacquer");
  set(p.floorStone, "stone");
  set(p.deskLeg, "metal");
  set(p.metal, "metal");
  set(p.monitor, "metal");
  set(p.doorLeaf, "metal");
  set(p.liftTrim, "brass");
  set(p.chair, "fabric");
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
    m.color.copy(color);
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
