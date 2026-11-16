// Material tweaks for Rocketbox avatars (shown as authored, no recolouring):
// - body and head: roughness comes from the avatar's roughness map (made from Rocketbox's specular
//   map), so eyes, lips and skin catch the light and cloth stays matte; inside the HQ they also
//   reflect the room environment a little. The head is a touch glossier than its map, so skin
//   reads as skin rather than chalk.
// - hair and eyelash cards ("_opacity"): alpha-tested with alpha-to-coverage, so the strand edges
//   are antialiased by MSAA instead of cut into hard card shapes, and still no transparency
//   sorting. The coverage ramp is one pixel wide above the cutoff, so nothing below the cutoff is
//   drawn even where MSAA is off. No environment map (the cards are flat, so the reflection shows
//   up as grey streaks across the hair).
// - glasses ("_glasses"): frames and lenses share one alpha texture; alpha-test keeps lenses clear
// Every texture gets anisotropic filtering, so cloth and faces stay sharp at an angle.
//
// Character shading (one small shader patch, no extra lights, no extra passes):
// - Wrapped diffuse for the direct lights (sun, interior key): the light wraps a little past the
//   terminator, more in red than in blue, which is the cheap stand-in for light scattering under
//   skin. Strong on the head, slight on the body (cloth softens the same way; hands are skin).
//   Specular keeps the true N·L, so no highlight leaks to the dark side.
// - A character key light: one extra directional light evaluated inside the character shader only
//   (not a scene light, so no other material sees it and the scene's light count is unchanged),
//   from above and to the left of the camera, so faces get form, eyes a catchlight and suits their
//   folds wherever the sun or the room lights happen to be. It goes through the same wrapped
//   diffuse and specular as the real lights.
// - A character rim light: a Fresnel term lit from above and behind the subject (in view space,
//   so it follows the camera), tinted partly by the surface colour. It separates dark suits and
//   hair from dark backgrounds the way a rim light does on a set, and costs a handful of ALU per
//   fragment.
//   Key and rim colours are shared uniforms, eased between outdoors and the interior (per theme)
//   by `updateCharacterLight`, so no material recompiles on the way in.
// - Hair: specular tinted toward the hair colour and scaled by the brightness of the painted
//   strands, so highlights follow the strands instead of lying across the cards as a grey band.
// - Body: the normal map a little stronger, so suit seams and folds read at play distance.
//
// Far characters (beyond the Near_Zone) draw with a variant of each body and head material that
// samples its textures 1.5 mip levels lower (Requirement 9.5). Every variant of a kind shares one
// program (same shader patch, same cache key), compiled during Warmup: near skin, far skin, hair.
// Hair cards and glasses keep their material: a mip bias on their alpha would thin the hair visibly.

import {
  Color,
  DoubleSide,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  ShaderChunk,
  type Texture,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { onInteriorEnvMap } from "../interior/surfaces";
import type { Theme } from "../interior/themes";

const ANISOTROPY = 8;

const live = new Set<MeshStandardMaterial>();
let envMap: Texture | null = null;
onInteriorEnvMap((t) => {
  envMap = t;
  for (const m of live) {
    m.envMap = t;
    m.needsUpdate = true;
  }
});

function sharpen(t: Texture | null) {
  if (t && t.anisotropy !== ANISOTROPY) {
    t.anisotropy = ANISOTROPY;
    t.needsUpdate = true;
  }
}

// --- Character light ------------------------------------------------------------------------

/** Key and rim light colour and strength (linear) per place. Indoors follows the theme's lamps. */
export const CHARACTER_LIGHT: Record<"outdoor" | Theme, { key: string; keyStrength: number; rim: string; rimStrength: number }> = {
  outdoor: { key: "#fffaf4", keyStrength: 0.55, rim: "#eef4ff", rimStrength: 0.32 },
  default: { key: "#fff5ea", keyStrength: 0.7, rim: "#fff1dc", rimStrength: 0.26 },
  halloween: { key: "#ffb36b", keyStrength: 0.38, rim: "#ffb36b", rimStrength: 0.16 },
};

/** The shared light uniforms: every character material holds these same objects. */
const keyUniform = { value: new Color() };
const rimUniform = { value: new Color() };
const keyTarget = new Color();
const rimTarget = new Color();
let lightFrame = -1;
let lightReady = false;

/**
 * Eases the character key and rim lights toward the place the player is in. Call every frame
 * from any character; only the first call of a frame does anything. `seconds` is the ease time.
 */
export function updateCharacterLight(frame: number, dt: number, inside: boolean, theme: Theme, seconds = 0.8): void {
  if (frame === lightFrame) return;
  lightFrame = frame;
  const l = CHARACTER_LIGHT[inside ? theme : "outdoor"];
  keyTarget.set(l.key).multiplyScalar(l.keyStrength);
  rimTarget.set(l.rim).multiplyScalar(l.rimStrength);
  const k = lightReady ? Math.min(dt / seconds, 1) : 1;
  lightReady = true;
  keyUniform.value.lerp(keyTarget, k);
  rimUniform.value.lerp(rimTarget, k);
}
updateCharacterLight(-2, 0, false, "default");

// --- Shader patch -----------------------------------------------------------------------------

type Kind = "skin" | "hair";
/** Per-material shading inputs (uniform values), kept on the material for its far variant. */
type Shading = { kind: Kind; wrap: Vector3; rim: number };

/** Wrap per channel (red scatters furthest under skin). */
const HEAD_WRAP = new Vector3(0.3, 0.16, 0.12);
const BODY_WRAP = new Vector3(0.18, 0.12, 0.1);
const HAIR_WRAP = new Vector3(0.12, 0.1, 0.08);

const PARS = /* glsl */ `
uniform vec3 pollyWrap;
uniform vec3 pollyKeyLight;
uniform vec3 pollyRimLight;
uniform float pollyRim;
vec3 pollySpecTint;
`;

const LIGHTS_PARS = ShaderChunk.lights_physical_pars_fragment
  .replace(
    "reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );",
    /* glsl */ `vec3 pollyIrradiance = saturate( ( vec3( dot( geometryNormal, directLight.direction ) ) + pollyWrap ) / ( 1.0 + pollyWrap ) ) * directLight.color;
	reflectedLight.directDiffuse += pollyIrradiance * diffuseBRDF * ( 1.0 - F );`,
  )
  .replace(
    "reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;",
    "reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation * pollySpecTint;",
  );

/** Specular tint: white for skin and cloth; toward the hair colour for hair cards. */
const SPEC_TINT = {
  skin: "pollySpecTint = vec3( 1.0 );",
  hair: /* glsl */ `{
		float pollyLuma = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
		vec3 pollyHue = diffuseColor.rgb / max( max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ), 0.02 );
		pollySpecTint = mix( vec3( 0.4 ), pollyHue, 0.7 ) * clamp( pollyLuma * 14.0, 0.12, 1.1 );
	}`,
};

const RIM = /* glsl */ `
	{
		vec3 pollyView = normalize( vViewPosition );
		float pollyFresnel = pow( 1.0 - saturate( dot( normal, pollyView ) ), 3.0 );
		float pollyFrom = saturate( dot( normal, vec3( 0.0, 0.8, -0.6 ) ) * 0.6 + 0.4 );
		vec3 pollyTint = mix( vec3( 0.55 ), min( diffuseColor.rgb * 2.5, vec3( 1.0 ) ), 0.6 );
		outgoingLight += pollyRimLight * pollyRim * pollyFresnel * pollyFrom * pollyTint;
	}
	#include <opaque_fragment>`;

/** The key light, from above and left of the camera (view space), through the material's own BRDF. */
const KEY = /* glsl */ `#include <lights_fragment_begin>
	{
		IncidentLight pollyKey;
		pollyKey.direction = vec3( -0.42, 0.52, 0.74 );
		pollyKey.color = pollyKeyLight;
		pollyKey.visible = true;
		RE_Direct( pollyKey, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}`;

/** Mip bias of far characters' textures. */
export const FAR_MIP_BIAS = 1.5;
const BIAS = FAR_MIP_BIAS.toFixed(1);
const FAR_CHUNKS = {
  map_fragment: ShaderChunk.map_fragment.replace("texture2D( map, vMapUv )", `texture2D( map, vMapUv, ${BIAS} )`),
  normal_fragment_maps: ShaderChunk.normal_fragment_maps.replaceAll("texture2D( normalMap, vNormalMapUv )", `texture2D( normalMap, vNormalMapUv, ${BIAS} )`),
  roughnessmap_fragment: ShaderChunk.roughnessmap_fragment.replace("texture2D( roughnessMap, vRoughnessMapUv )", `texture2D( roughnessMap, vRoughnessMapUv, ${BIAS} )`),
};

if (!LIGHTS_PARS.includes("pollyIrradiance") || !LIGHTS_PARS.includes("pollySpecTint")) {
  console.warn("[characters] three.js lighting chunk changed; character wrap lighting not applied");
}

const shadingOf = new WeakMap<Material, Shading>();

function patch(shader: WebGLProgramParametersWithUniforms, s: Shading, far: boolean) {
  shader.uniforms.pollyWrap = { value: s.wrap };
  shader.uniforms.pollyRim = { value: s.rim };
  shader.uniforms.pollyKeyLight = keyUniform;
  shader.uniforms.pollyRimLight = rimUniform;
  let fs = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${PARS}`)
    .replace("#include <lights_physical_pars_fragment>", LIGHTS_PARS)
    .replace("#include <lights_fragment_begin>", `${SPEC_TINT[s.kind]}\n\t${KEY}`)
    .replace("#include <opaque_fragment>", RIM);
  if (far) for (const [chunk, code] of Object.entries(FAR_CHUNKS)) fs = fs.replace(`#include <${chunk}>`, code);
  shader.fragmentShader = fs;
}

const CACHE_KEYS = { skin: "polly-character", hair: "polly-character-hair", far: "polly-character-far" } as const;

function applyShading(mat: MeshStandardMaterial, s: Shading, far: boolean) {
  shadingOf.set(mat, s);
  mat.onBeforeCompile = (shader) => patch(shader, s, far);
  const key = far ? CACHE_KEYS.far : CACHE_KEYS[s.kind];
  mat.customProgramCacheKey = () => key;
}

/** Clones one avatar material and adjusts it for real-time rendering. */
export function prepareMaterial(source: Material): Material {
  const mat = source.clone() as MeshStandardMaterial;
  const name = source.name.toLowerCase();
  for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) sharpen(t);
  mat.metalness = 0;
  mat.roughness = mat.roughnessMap ? 1 : 0.78;
  mat.envMapIntensity = 0.45;
  if (name.endsWith("_opacity")) {
    mat.transparent = false;
    mat.alphaTest = 0.4;
    mat.alphaToCoverage = true;
    mat.depthWrite = true;
    mat.side = DoubleSide;
    mat.roughness = 0.5;
    applyShading(mat, { kind: "hair", wrap: HAIR_WRAP, rim: 0.6 }, false);
    return mat;
  } else if (name.endsWith("_glasses")) {
    mat.transparent = false;
    mat.alphaTest = 0.3;
    mat.side = DoubleSide;
    mat.roughness = 0.2;
    mat.envMapIntensity = 0.8;
  } else {
    const head = name.endsWith("_head");
    // Skin a little glossier than its map; the suit's room reflection a little lower, so dark
    // cloth stays dark indoors (the rim gives its edges their definition instead).
    if (head && mat.roughnessMap) mat.roughness = 0.86;
    if (!head) {
      mat.envMapIntensity = 0.35;
      mat.normalScale.multiplyScalar(1.35);
    }
    applyShading(mat, { kind: "skin", wrap: head ? HEAD_WRAP : BODY_WRAP, rim: 1 }, false);
  }
  mat.envMap = envMap;
  live.add(mat);
  mat.addEventListener("dispose", () => live.delete(mat));
  return mat;
}

const farVariants = new WeakMap<Material, Material>();

/**
 * The far variant of a material from `prepareMaterial`: the same material with mip-biased texture
 * sampling. Cached per material and disposed with it. Alpha-tested materials return themselves.
 */
export function farMaterial(near: Material): Material {
  if (near.alphaTest > 0) return near;
  let far = farVariants.get(near);
  if (!far) {
    const m = near.clone() as MeshStandardMaterial;
    const s = shadingOf.get(near) ?? { kind: "skin", wrap: BODY_WRAP, rim: 1 };
    applyShading(m, s, true);
    m.envMap = (near as MeshStandardMaterial).envMap;
    if (live.has(near as MeshStandardMaterial)) {
      live.add(m);
      m.addEventListener("dispose", () => live.delete(m));
    }
    near.addEventListener("dispose", () => m.dispose());
    farVariants.set(near, m);
    far = m;
  }
  return far;
}

/** One avatar mesh with its near (prepared) and far (mip-biased) materials. */
export type AvatarMesh = { mesh: Mesh; near: Material | Material[]; far: Material | Material[] };

/**
 * Prepares a cloned avatar for drawing: shadows on, no per-mesh frustum culling (the character
 * culls as a whole, by tier), prepared materials and their far variants. Used by `Character` and
 * by the warmup in preload.ts, so both build the same programs.
 */
export function prepareAvatar(root: Object3D): AvatarMesh[] {
  const out: AvatarMesh[] = [];
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const near = list.map(prepareMaterial);
    const far = near.map(farMaterial);
    mesh.material = Array.isArray(mesh.material) ? near : near[0];
    out.push({ mesh, near: mesh.material, far: Array.isArray(mesh.material) ? far : far[0] });
  });
  return out;
}
