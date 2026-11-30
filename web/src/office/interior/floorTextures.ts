// Floor finishes, built once and kept for the session: honed Carrara for the lobby, light
// white oak planks for the office floors, smoked oak planks under their lounges, smoked oak
// herringbone for the CEO office, polished concrete for the Amenity floor and the kitchens, and a
// terrazzo walkway in the lobby (floorZones.ts says which goes where).
//
// Every finish is a photographed CC0 set (Poly Haven, ambientCG) as KTX2, see interiorTextures.ts
// and scripts/textures. The woods are graded to their finish when the textures are built (tone and
// saturation; the grain stays as scanned), so here they are drawn as they are. The floor caps'
// UVs are their HQ-local metres, so each texture repeats every `tile` metres: the scan's own size,
// so planks and boards are their real width.

import { MeshStandardMaterial } from "three";
import type { Finish } from "./floorZones";
import { onInteriorEnvMap, textureUrl, tilingTexture } from "./surfaces";

/** The floor finishes: the base cap of each floor and the zone patches laid over it. */
export type FloorFinish = Finish;

/**
 * A photographed finish: its texture set, the metres one repeat covers, `roughness` (multiplies
 * the roughness map), how much it reflects the environment and its colour multiplier.
 */
type Scan = { name: string; tile: number; roughness: number; env: number; ext?: "webp"; color: [number, number, number] };

export const SCANNED: Record<FloorFinish, Scan> = {
  // The lobby: polished Carrara (ambientCG Marble012), large-format: about 0.13 (map mean 0.07). A
  // touch warm, so the white stone sits with the oak and the terrazzo walkway.
  stone: { name: "marble_carrara", tile: 3.2, roughness: 1.8, env: 0.8, ext: "webp", color: [0.84, 0.8, 0.75] },
  // Light white oak, 0.2 m planks (Poly Haven laminate_floor_02, 1.7 m a repeat): a matt lacquer,
  // about 0.5 (map mean 0.38), so the key light makes a soft sheen, not a wet glare.
  oak: { name: "oak_light", tile: 1.7, roughness: 1.3, env: 0.45, ext: "webp", color: [1, 1, 1] },
  // Smoked oak, wide planks (Poly Haven wood_floor, 1.7 m): oiled, about 0.47 (map mean 0.47).
  smoked: { name: "oak_smoked", tile: 1.7, roughness: 1, env: 0.55, ext: "webp", color: [1, 1, 1] },
  // Smoked oak herringbone, boards about 0.5 m by 0.08 m (Poly Haven herringbone_parquet). The
  // scan is a high-gloss lacquer (map mean 0.1): drawn satin, about 0.42.
  herringbone: { name: "herringbone_smoked", tile: 2.6, roughness: 4.2, env: 0.55, ext: "webp", color: [1, 1, 1] },
  // Polished terrazzo: about 0.26 (map mean 0.22).
  terrazzo: { name: "terrazzo_white", tile: 0.8, roughness: 1.2, env: 0.7, ext: "webp", color: [0.74, 0.74, 0.74] },
  // Polished concrete: about 0.3 (map mean 0.54), lifted to a light warm grey.
  concrete: { name: "concrete_polished", tile: 2.4, roughness: 0.55, env: 0.75, ext: "webp", color: [2.1, 2.1, 2.1] },
  // The Game Room's carpet (generated, scripts/textures): deep slate cut pile, fully matte, with a
  // sparse confetti in the brand's colours.
  carpet: { name: "carpet_game", tile: 3.2, roughness: 1, env: 0.12, ext: "webp", color: [0.95, 0.95, 0.95] },
  // The Game Room v3. Dark polished concrete (ambientCG Concrete017, graded dark): a satin polish.
  concreteDark: { name: "concrete_dark", tile: 2.4, roughness: 0.8, env: 0.8, ext: "webp", color: [1, 1, 1] },
  // Dark oiled herringbone (ambientCG WoodFloor014, graded dark): about 0.45.
  herringboneDark: { name: "herringbone_dark", tile: 1.6, roughness: 1, env: 0.5, ext: "webp", color: [1, 1, 1] },
  // Dark cut-pile carpet (ambientCG Carpet004): matte.
  carpetDark: { name: "carpet_dark", tile: 1.2, roughness: 1, env: 0.08, ext: "webp", color: [0.5, 0.47, 0.55] },
  // Black rubber sports floor (ambientCG Rubber001).
  rubber: { name: "rubber_floor", tile: 1.5, roughness: 1, env: 0.2, ext: "webp", color: [1, 1, 1] },
};

const materials = new Map<string, MeshStandardMaterial>();

/** The floor material of a finish: built on first use, kept for the session. */
export function floorMaterial(finish: FloorFinish): MeshStandardMaterial {
  const key = `${finish}`;
  let m = materials.get(key);
  if (!m) {
    const scan = SCANNED[finish];
    m = new MeshStandardMaterial({
      map: tilingTexture(textureUrl(scan.name, "diff", scan.ext), scan.tile, true),
      normalMap: tilingTexture(textureUrl(scan.name, "nor", scan.ext), scan.tile, false),
      roughnessMap: tilingTexture(textureUrl(scan.name, "rough", scan.ext), scan.tile, false),
      roughness: scan.roughness,
      metalness: 0,
      envMapIntensity: scan.env,
    });
    m.color.setRGB(...scan.color);
    const mat = m;
    onInteriorEnvMap((t) => {
      mat.envMap = t;
      mat.needsUpdate = true;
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
export function patchMaterial(finish: FloorFinish): MeshStandardMaterial {
  const key = `${finish}`;
  let m = patchMaterials.get(key);
  if (!m) {
    m = floorMaterial(finish).clone();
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
