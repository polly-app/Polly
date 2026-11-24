// Run-time side of the baked interior light: which shells have a valid bake, their lightmap
// textures, and the baked variants of the shell's materials.
//
// A baked material is a clone of the shell's material (textures shared) with the type's lightmap on
// the second UV set. Its shader keeps only a small share of the live lights and of the environment
// map's diffuse light (`LIVE` below): the bake already holds the room's light, including what the
// live lights stand in for, so counting both would flatten it again. Specular reflections of the
// environment stay, darkened where the bake is dark (corners do not shine). The clones of every
// material share one program per feature set, with the same defines in both themes, so a theme
// switch compiles nothing new: the theme only changes the texture and `lightMapIntensity`.
//
// Lightmaps are 8-bit sRGB WebP (see scripts/bake/bake-lightmaps.mjs): `scale` in the manifest
// takes them back to the bake's units. No mipmaps (the maps are smooth, and mip levels would
// bleed between charts); loaded once per (type, theme) and kept for the session.

import { isHq } from "../building";
import { LinearFilter, type Material, MeshStandardMaterial, SRGBColorSpace, Texture, type WebGLRenderer } from "three";
import { floorMaterial, patchMaterial } from "../floorTextures";
import { baseFinish, PATCH_FINISHES } from "../floorZones";
import { themedMaterial } from "../sharedGfx";
import { shellMaterial } from "../shellMaterials";
import { onInteriorEnvMap } from "../surfaces";
import type { Theme } from "../themes";
import { BAKE_TYPES, type BakedShell, type BakeType, bakedShell, bakeTypeFor, type PartId } from "./bakeScene";
import manifestJson from "./manifest.json";

type ManifestEntry = { layoutKey: string; texel: number; size: [number, number]; themes: Partial<Record<Theme, { file: string; scale: number }>> };
export type LightmapManifest = { version: number; types: Partial<Record<BakeType, ManifestEntry>> };
export const MANIFEST = manifestJson as LightmapManifest;

/**
 * Brightness of the bake in each theme, from the bake's light units (Blender watts) to the app's.
 * The scale per image is undone separately, so this stays valid across re-bakes. Halloween's
 * lights are far weaker (pools of amber in the dark), so its exposure is higher: the mood comes
 * from the contrast between pools and shade, not from crushing everything.
 */
export const EXPOSURE: Record<Theme, number> = { default: 0.18, halloween: 1.0 };

/** Share of the live lights (ambient, sky, key) and of the environment's diffuse light kept on baked surfaces. */
const LIVE = 0.12;
const IBL = 0.08;
/** Irradiance (lightmap units) at which environment reflections are no longer darkened. */
const SPEC_REF = 1.2;

const shells = new Map<BakeType, BakedShell | null>();
const warned = new Set<BakeType>();

/**
 * The baked shell of a level, or null when there is no valid bake for its type (no browser, not
 * baked yet, or baked for another layout: re-run `pnpm bake`).
 */
export function bakedShellFor(level: number): BakedShell | null {
  if (typeof document === "undefined") return null;
  // The bakes are of the HQ's shells: a department's tower has none (and must not check the HQ's
  // bakes against its own floors, which would mark them stale for the session).
  if (!isHq()) return null;
  const type = bakeTypeFor(level);
  if (shells.has(type)) return shells.get(type) ?? null;
  const entry = MANIFEST.types[type];
  let shell: BakedShell | null = null;
  if (entry) {
    try {
      shell = bakedShell(type, entry.texel);
      if (shell.layoutKey !== entry.layoutKey) {
        if (!warned.has(type)) console.warn(`[interior] the ${type} lightmap is stale (layout ${shell.layoutKey}, baked ${entry.layoutKey}); run \`pnpm bake\` in web/`);
        warned.add(type);
        shell = null;
      }
    } catch (e) {
      console.warn(`[interior] the ${type} shell could not be unwrapped for its lightmap`, e);
      shell = null;
    }
  }
  shells.set(type, shell);
  return shell;
}

const base = (import.meta.env?.BASE_URL ?? "./").replace(/\/?$/, "/");
const maps = new Map<string, Texture | null>();
const decoded = new Map<Texture, Promise<void>>();
/** The renderer, once the prewarm has run: a lightmap is uploaded as soon as it is decoded. */
let renderer: WebGLRenderer | null = null;

/**
 * The lightmap of a type in a theme, or null when it was not baked. Loaded once, kept. The image is
 * decoded off the main thread (`img.decode()`) before the texture takes it, and uploaded right
 * away when the renderer is known, so no frame ever decodes or uploads a lightmap while drawing.
 */
export function lightmapFor(type: BakeType, theme: Theme): Texture | null {
  const key = `${type}:${theme}`;
  if (maps.has(key)) return maps.get(key) ?? null;
  const file = MANIFEST.types[type]?.themes[theme]?.file;
  let t: Texture | null = null;
  if (file && typeof document !== "undefined") {
    const tex = new Texture();
    tex.channel = 1;
    tex.colorSpace = SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    const img = new Image();
    img.decoding = "async";
    img.src = `${base}lightmaps/${file}`;
    decoded.set(
      tex,
      img.decode().then(
        () => {
          tex.image = img;
          tex.needsUpdate = true;
          renderer?.initTexture(tex);
        },
        (e) => console.warn(`[interior] lightmap ${file} failed to load`, e),
      ),
    );
    t = tex;
  }
  maps.set(key, t);
  return t;
}

/**
 * Extra exposure per bake type, on top of `EXPOSURE`. The Meeting floor's hall hangs no linear
 * lights (nothing may hang in front of its screens): its recessed lights and hidden uplights give
 * a softer room, lifted to read as light as the office floors.
 */
export const TYPE_EXPOSURE: Partial<Record<BakeType, number>> = { meeting: 1.3 };

/** `lightMapIntensity` for a type and theme: back to the bake's units (and radiance to irradiance). */
export function lightmapIntensity(type: BakeType, theme: Theme): number {
  const scale = MANIFEST.types[type]?.themes[theme]?.scale ?? 1;
  return Math.PI * scale * EXPOSURE[theme] * (TYPE_EXPOSURE[type] ?? 1);
}

/** The shell's own material for each baked part (the baked variant is cloned from it). */
export function shellPartMaterial(id: PartId, level: number, theme: Theme): Material {
  switch (id) {
    case "floor":
      return floorMaterial(baseFinish(level), theme);
    case "ceiling":
    case "soffit":
      return shellMaterial(theme, id);
    case "columns":
      return shellMaterial(theme, "column");
    case "core":
      return shellMaterial(theme, "plaster");
    case "cladSlats":
    case "raftSlats":
      return shellMaterial(theme, "slats");
    case "cladDark":
      return shellMaterial(theme, "dark");
    case "cladFrame":
      return shellMaterial(theme, "bronze");
    case "sills":
      return themedMaterial(theme, "sill");
    case "accentMeeting":
    case "accentKitchen":
    case "accentLobby":
    case "display":
    case "plaster":
    case "slats":
      return shellMaterial(theme, id);
  }
}


/** Every baked material of a theme, for the interior prewarm (programs compiled before entry). */
export function bakedMaterialsFor(theme: Theme): Material[] {
  const out = new Set<Material>();
  for (const type of BAKE_TYPES) {
    const level = type === "lobby" ? 0 : type === "office" ? 1 : type === "amenity" ? 26 : 27;
    const shell = bakedShellFor(level);
    if (!shell) continue;
    for (const { id } of shell.parts) out.add(bakedMaterial(shellPartMaterial(id, level, theme), type, theme));
    for (const f of PATCH_FINISHES) out.add(bakedMaterial(patchMaterial(f, theme), type, theme));
  }
  return [...out];
}

/**
 * Loads every lightmap of a theme and waits until the lobby's and the office floors' are decoded
 * and uploaded, so the first frame that shows them (walking in, a theme switch) does not stall.
 * The special floors' follow on their own, well before a ride can reach them. Resolves after 5 s
 * whatever happens: a slow or missing file must not hold up a theme switch.
 */
export async function uploadLightmaps(gl: WebGLRenderer, theme: Theme): Promise<void> {
  renderer = gl;
  for (const t of BAKE_TYPES) lightmapFor(t, theme);
  const first = (["lobby", "office"] as const).map((t) => lightmapFor(t, theme)).map((t) => (t ? decoded.get(t) : undefined));
  await Promise.race([Promise.all(first), new Promise((r) => setTimeout(r, 5000))]);
}

const LUMA = "vec3( 0.2126, 0.7152, 0.0722 )";
/**
 * One function for every baked clone, so they share programs (three keys programs by this
 * function's source): live lights scaled down before the lightmap is added, the environment's
 * diffuse share scaled down after it, and environment reflections darkened where the bake is dark.
 */
function patchBaked(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <lights_fragment_maps>",
    `#ifdef USE_LIGHTMAP
	irradiance *= BAKED_LIVE;
	reflectedLight.directDiffuse *= BAKED_LIVE;
#endif
#include <lights_fragment_maps>
#ifdef USE_LIGHTMAP
	iblIrradiance *= BAKED_IBL;
	#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
		radiance *= clamp( dot( lightMapTexel.rgb * lightMapIntensity, ${LUMA} ) / BAKED_SPEC_REF, 0.12, 1.0 );
	#endif
#endif`,
  );
}

const clones = new Map<string, Material>();

/**
 * The baked variant of a shell material for a bake type and theme: a clone with the lightmap and
 * the patched shader, kept for the session. Materials other than MeshStandardMaterial come back
 * unchanged.
 */
export function bakedMaterial(material: Material, type: BakeType, theme: Theme): Material {
  if (!(material as MeshStandardMaterial).isMeshStandardMaterial) return material;
  const key = `${material.uuid}:${type}:${theme}`;
  const hit = clones.get(key);
  if (hit) return hit;
  const map = lightmapFor(type, theme);
  if (!map) return material;
  const m = (material as MeshStandardMaterial).clone();
  m.lightMap = map;
  m.lightMapIntensity = lightmapIntensity(type, theme);
  // The bake holds the bounce the shell faked with emission (the ceiling's glow).
  m.emissive.setScalar(0);
  m.emissiveMap = null;
  m.defines = { ...m.defines, BAKED_LIVE: LIVE.toFixed(3), BAKED_IBL: IBL.toFixed(3), BAKED_SPEC_REF: SPEC_REF.toFixed(3) };
  m.onBeforeCompile = patchBaked;
  onInteriorEnvMap((t) => {
    if (m.envMap === t) return;
    m.envMap = t;
    m.needsUpdate = true;
  });
  clones.set(key, m);
  return m;
}
