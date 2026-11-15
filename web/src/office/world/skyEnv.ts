// The outdoor sky as a prefiltered environment map: the sky dome (gradient, sun, clouds) rendered
// once into a cube from above the plaza, then blurred per roughness level by three's PMREM
// generator. Glass mullions, aluminium fins, cornices and other outdoor metal and stone reflect it.
//
// The target is created at import, before any material compiles, so the materials that use it
// compile once with an environment map and never recompile when it is filled in. It is filled on
// the sky dome's first frame (see Sky.tsx) and again only when asked (a theme switch), never per
// frame. Interior materials have their own map (interior/InteriorRuntime.tsx) and never use this
// one; it is not the scene's environment.

import {
  CubeCamera,
  type Fog,
  type FogExp2,
  HalfFloatType,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  type Material,
  Mesh,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from "three";

/**
 * Cube face size. Mullions and fins reflect blurred levels; glass shows the sharpest level where
 * its tower's probe (256) sees open sky, so clouds in the glass are twice as crisp.
 */
const SIZE = 512;
/** PMREMGenerator's smallest level is 2^LOD_MIN texels; the material compiles against this count. */
const LOD_MIN = 3;
/** Where the sky is seen from: above the plaza, under the cloud base. */
const EYE_HEIGHT = 80;

/** A target laid out exactly like PMREMGenerator's own (so `fromCubemap` can render into it). */
function pmremTarget(size: number): WebGLCubeRenderTarget {
  const target = new WebGLCubeRenderTarget(size, {
    minFilter: LinearMipmapLinearFilter,
    generateMipmaps: false,
    type: HalfFloatType,
    colorSpace: LinearSRGBColorSpace,
    depthBuffer: false,
  });
  const texture = target.texture as typeof target.texture & { isPMREMTexture: boolean; mipmaps: { width: number; height: number }[] };
  for (let lod = 0; lod <= Math.log2(size) - LOD_MIN; lod++) texture.mipmaps.push({ width: size >> lod, height: size >> lod });
  texture.name = "PMREM";
  texture.isPMREMTexture = true;
  return target;
}

const target = pmremTarget(SIZE);

export const SKY_ENV = {
  /** The prefiltered sky; black until the first capture. */
  texture: target.texture,
  /** Highest mip level (the roughest), for shaders that pick a level themselves. */
  maxLod: Math.log2(SIZE) - LOD_MIN,
  /** 1 once the sky has been captured (shader uniform). */
  ready: { value: 0 },
};

/** GLSL: `skyEnv(dir, roughness)` samples the prefiltered sky at the level for that roughness. */
export const skyEnvGLSL = /* glsl */ `
uniform samplerCube uSkyEnv;
uniform float uSkyEnvReady;
vec3 skyEnv(vec3 dir, float roughness) {
  float r = clamp(roughness, 0.0, 1.0);
  return textureLod(uSkyEnv, dir, ${SKY_ENV.maxLod.toFixed(1)} * r * (2.0 - r)).rgb;
}
vec3 skyEnvLod(vec3 dir, float lod) {
  return textureLod(uSkyEnv, dir, lod).rgb;
}
`;

export const skyEnvUniforms = () => ({ uSkyEnv: { value: SKY_ENV.texture }, uSkyEnvReady: SKY_ENV.ready });

let pending = true;
/** Asks for a fresh capture on the sky dome's next frame (a theme or time-of-day change). */
export function invalidateSkyEnv(): void {
  pending = true;
}

/**
 * Renders the sky into the environment map if a capture is pending. `skyMaterial` is the dome's
 * own material (so no new program compiles), drawn alone in a scene of its own with the main
 * scene's fog for the horizon haze.
 */
export function captureSkyEnv(gl: WebGLRenderer, skyMaterial: Material, fog: Fog | FogExp2 | null): boolean {
  if (!pending) return false;
  pending = false;
  const scene = new Scene();
  scene.fog = fog;
  const geometry = new SphereGeometry(9000, 32, 16);
  const dome = new Mesh(geometry, skyMaterial);
  dome.frustumCulled = false;
  dome.position.set(0, EYE_HEIGHT, 0);
  scene.add(dome);
  const source = new WebGLCubeRenderTarget(SIZE, { type: HalfFloatType, generateMipmaps: false, depthBuffer: false });
  const camera = new CubeCamera(1, 20000, source);
  camera.position.set(0, EYE_HEIGHT, 0);
  const pmrem = new PMREMGenerator(gl);
  const previous = gl.getRenderTarget();
  try {
    camera.update(gl, scene);
    pmrem.fromCubemap(source.texture, target);
    SKY_ENV.ready.value = 1;
  } finally {
    gl.setRenderTarget(previous);
    pmrem.dispose();
    source.dispose();
    geometry.dispose();
  }
  return true;
}
