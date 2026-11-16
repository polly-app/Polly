// The towers' solid parts (fins, cornices, parapets, stone piers, roof plant, street furniture)
// are one mesh per tower with one material, coloured per vertex from the COL palette. This gives
// each palette colour its own finish as well: anodised aluminium and steel are metals that
// reflect the sky (skyEnv.ts), polished granite has a sheen, painted plant stays matte. The
// finish rides in a per-vertex attribute (aSurf: metalness, roughness, speckle) derived from the colour,
// so the geometry builders don't change.
//
// Two finishes carry a pattern, drawn procedurally from the world position so the merged mesh
// needs no UVs: stone and granite get a fine speckle, and wood (any primitive built with
// `grain`, which writes its grain direction into aGrain) gets streaks along the grain.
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

/** Strength of the stone speckle per palette colour (0: none). */
const SPECKLE = new Map([COL.stone, COL.granite, COL.graniteDark, COL.concrete, COL.terrace].map((c, i) => [key(c.r, c.g, c.b), [0.09, 0.12, 0.14, 0.07, 0.07][i]]));

/** Speckle strength for a vertex colour. */
export function speckleOf(r: number, g: number, b: number): number {
  return SPECKLE.get(key(r, g, b)) ?? 0;
}

/** Adds the aSurf attribute (metalness, roughness, speckle) to a solid geometry from its vertex colours. */
export function addFinish(geometry: BufferGeometry): BufferGeometry {
  const color = geometry.getAttribute("color");
  const surf = new Float32Array(color.count * 3);
  for (let i = 0; i < color.count; i++) {
    const [r, g, b] = [color.getX(i), color.getY(i), color.getZ(i)];
    surf.set([...finishOf(r, g, b), speckleOf(r, g, b)], i * 3);
  }
  geometry.setAttribute("aSurf", new BufferAttribute(surf, 3));
  return geometry;
}

const PATTERN_GLSL = /* glsl */ `
float surfHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float surfNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(surfHash(i), surfHash(i + vec3(1, 0, 0)), f.x), mix(surfHash(i + vec3(0, 1, 0)), surfHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(surfHash(i + vec3(0, 0, 1)), surfHash(i + vec3(1, 0, 1)), f.x), mix(surfHash(i + vec3(0, 1, 1)), surfHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

const IBL_DIFFUSE = "iblIrradiance += getIBLIrradiance( geometryNormal );";
const LIGHTS_NO_IBL_DIFFUSE = ShaderChunk.lights_fragment_maps.replace(IBL_DIFFUSE, "");
if (LIGHTS_NO_IBL_DIFFUSE === ShaderChunk.lights_fragment_maps) console.warn("[towerSurface] three.js lights chunk changed; sky diffuse not removed");

/** The shared tower solid material (vertex colours, per-vertex finish, sky reflections). */
export function towerSolidMaterial(): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1, envMap: SKY_ENV.texture, envMapIntensity: 1 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "void main() {",
      // The geometry is built in world space, so the position is the world position.
      "attribute vec3 aSurf;\nattribute vec3 aGrain;\nvarying vec3 vSurf;\nvarying vec3 vGrain;\nvarying vec3 vSurfPos;\nvoid main() {\n  vSurf = aSurf;\n  vGrain = aGrain;\n  vSurfPos = position;",
    );
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `varying vec3 vSurf;\nvarying vec3 vGrain;\nvarying vec3 vSurfPos;\n${PATTERN_GLSL}\nvoid main() {`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  if (vSurf.z > 0.0) {
    // Stone: fine grains and a soft cloud.
    float grains = surfNoise(vSurfPos * 38.0) * 0.6 + surfNoise(vSurfPos * 91.0) * 0.4;
    float cloud = surfNoise(vSurfPos * 2.3);
    diffuseColor.rgb *= 1.0 + (grains - 0.5) * vSurf.z * 2.6 + (cloud - 0.5) * vSurf.z * 1.2;
  }
  if (dot(vGrain, vGrain) > 0.25) {
    // Wood: streaks along the grain, and a slow figure along the board.
    vec3 d = normalize(vGrain);
    float along = dot(vSurfPos, d);
    vec3 across = vSurfPos - d * along;
    float figure = surfNoise(across * 7.0 + d * along * 0.6);
    float streaks = surfNoise(across * 70.0 + d * (along * 1.2 + figure * 2.0));
    float fine = surfNoise(across * 190.0 + d * along * 3.0);
    diffuseColor.rgb *= 0.8 + 0.22 * streaks + 0.12 * fine - 0.1 * smoothstep(0.55, 0.9, figure);
  }`,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = vSurf.y;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n  metalnessFactor = vSurf.x;")
      // Reflections from the sky map, but no diffuse light from it (see above).
      .replace("#include <lights_fragment_maps>", LIGHTS_NO_IBL_DIFFUSE);
  };
  mat.customProgramCacheKey = () => "polly-tower-solid-2";
  return mat;
}
