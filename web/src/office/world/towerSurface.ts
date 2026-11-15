// The towers' solid parts (fins, cornices, parapets, stone piers, roof plant, street furniture)
// are one mesh per tower with one material, coloured per vertex from the COL palette. This gives
// each palette colour its own finish as well: anodised aluminium and steel are metals that
// reflect the sky (skyEnv.ts), polished granite has a sheen, painted plant stays matte. The
// finish rides in a per-vertex attribute (aSurf: metalness, roughness) derived from the colour,
// so the geometry builders don't change.
//
// The sky map adds reflections only: its diffuse light is left out, because the hemisphere light
// already lights the towers from the sky and counting it twice would wash them out.

import { BufferAttribute, type BufferGeometry, type Color, MeshStandardMaterial, ShaderChunk } from "three";
import { SKY_ENV } from "./skyEnv";
import { COL } from "./towerParts";

type Finish = [metalness: number, roughness: number];

/** Paint, concrete, planting: matte. */
const DEFAULT_FINISH: Finish = [0, 0.78];

const FINISHES: [Color, Finish][] = [
  [COL.aluminium, [0.45, 0.34]],
  [COL.steel, [0.55, 0.4]],
  [COL.duct, [0.6, 0.42]],
  [COL.crane, [0.25, 0.4]],
  [COL.dark, [0.55, 0.36]],
  [COL.shutter, [0.5, 0.45]],
  [COL.tank, [0.45, 0.42]],
  [COL.doorGlass, [0.2, 0.08]],
  [COL.solar, [0.2, 0.12]],
  [COL.stone, [0, 0.55]],
  [COL.granite, [0, 0.5]],
  [COL.graniteDark, [0, 0.3]],
  [COL.white, [0, 0.45]],
  [COL.unit, [0.15, 0.5]],
];

const key = (r: number, g: number, b: number) => `${Math.round(r * 4096)},${Math.round(g * 4096)},${Math.round(b * 4096)}`;
const BY_COLOR = new Map(FINISHES.map(([c, f]) => [key(c.r, c.g, c.b), f]));

/** Finish for a vertex colour (linear RGB, as the builders write it). */
export function finishOf(r: number, g: number, b: number): Finish {
  return BY_COLOR.get(key(r, g, b)) ?? DEFAULT_FINISH;
}

/** Adds the aSurf attribute to a solid geometry from its vertex colours. */
export function addFinish(geometry: BufferGeometry): BufferGeometry {
  const color = geometry.getAttribute("color");
  const surf = new Float32Array(color.count * 2);
  for (let i = 0; i < color.count; i++) surf.set(finishOf(color.getX(i), color.getY(i), color.getZ(i)), i * 2);
  geometry.setAttribute("aSurf", new BufferAttribute(surf, 2));
  return geometry;
}

const IBL_DIFFUSE = "iblIrradiance += getIBLIrradiance( geometryNormal );";
const LIGHTS_NO_IBL_DIFFUSE = ShaderChunk.lights_fragment_maps.replace(IBL_DIFFUSE, "");
if (LIGHTS_NO_IBL_DIFFUSE === ShaderChunk.lights_fragment_maps) console.warn("[towerSurface] three.js lights chunk changed; sky diffuse not removed");

/** The shared tower solid material (vertex colours, per-vertex finish, sky reflections). */
export function towerSolidMaterial(): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1, envMap: SKY_ENV.texture, envMapIntensity: 1 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", "attribute vec2 aSurf;\nvarying vec2 vSurf;\nvoid main() {\n  vSurf = aSurf;");
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "varying vec2 vSurf;\nvoid main() {")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = vSurf.y;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n  metalnessFactor = vSurf.x;")
      // Reflections from the sky map, but no diffuse light from it (see above).
      .replace("#include <lights_fragment_maps>", LIGHTS_NO_IBL_DIFFUSE);
  };
  mat.customProgramCacheKey = () => "polly-tower-solid-1";
  return mat;
}
