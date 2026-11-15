// Render statistics read from the renderer and the scene, and the texture memory estimate.
import {
  FloatType,
  HalfFloatType,
  type Material,
  type Object3D,
  RGB_ETC1_Format,
  RGB_ETC2_Format,
  RGB_S3TC_DXT1_Format,
  RGBA_ASTC_4x4_Format,
  RGBA_BPTC_Format,
  RGBA_ETC2_EAC_Format,
  RGBA_S3TC_DXT5_Format,
  RGBAFormat,
  type Texture,
  type WebGLRenderer,
} from "three";
import { displayRate, p95, type RingBuffer } from "./frameStats";
import { type GpuFormat, textureBytes } from "./textureMemory";

export type RenderStats = {
  fps: number;
  frameP95: number;
  displayRate: number;
  drawCalls: number;
  triangles: number;
  textures: number;
  textureMemoryBytes: number;
  programs: number;
};

function formatOf(t: Texture): GpuFormat {
  // A CompressedTexture holding plain RGBA (KTX2Loader without GPU support for any compressed
  // format, or an interior texture's fallback) is stored uncompressed.
  if ((t as { isCompressedTexture?: boolean }).isCompressedTexture && (t.format as number) !== RGBAFormat) {
    switch (t.format as number) {
      case RGBA_BPTC_Format:
      case RGBA_S3TC_DXT5_Format:
        return "bc7";
      case RGBA_ASTC_4x4_Format:
        return "astc4x4";
      case RGB_ETC2_Format:
      case RGB_ETC1_Format:
      case RGB_S3TC_DXT1_Format:
        return "etc2-rgb";
      case RGBA_ETC2_EAC_Format:
        return "etc2-rgba";
      default:
        return "bc7";
    }
  }
  if (t.type === HalfFloatType) return "rgba16f";
  if (t.type === FloatType) return "rgba32f";
  return "rgba8";
}

/** Estimated GPU bytes for a texture: its base level with a mip chain when it has one. */
export function estimateTextureBytes(t: Texture): number {
  const img = (t.image ?? {}) as { width?: number; height?: number } | { width?: number; height?: number }[];
  const faces = Array.isArray(img) ? img.length : 1;
  const base = (Array.isArray(img) ? img[0] : img) ?? {};
  const w = base.width ?? 0;
  const h = base.height ?? 0;
  const compressed = (t as { isCompressedTexture?: boolean }).isCompressedTexture;
  const mips = compressed ? (t.mipmaps?.length ?? 0) > 1 || t.generateMipmaps : t.generateMipmaps;
  return textureBytes(w, h, formatOf(t), mips) * Math.max(faces, 1);
}

// The registry: textures loaders and warmup report as uploaded. Scene textures are found by a scan.
const registry = new Map<string, number>();

export function registerTexture(t: Texture): void {
  registry.set(t.uuid, estimateTextureBytes(t));
}
export function unregisterTexture(t: Texture): void {
  registry.delete(t.uuid);
}

function texturesOf(m: Material, out: Map<string, Texture>) {
  const rec = m as unknown as Record<string, unknown> & { uniforms?: Record<string, { value: unknown }> };
  for (const k in rec) {
    const v = rec[k] as Texture | null;
    if (v && (v as { isTexture?: boolean }).isTexture) out.set(v.uuid, v);
  }
  if (rec.uniforms) {
    for (const k in rec.uniforms) {
      const v = rec.uniforms[k]?.value as Texture | null;
      if (v && (v as { isTexture?: boolean }).isTexture) out.set(v.uuid, v);
    }
  }
}

/** Unique textures used by visible materials, plus registered ones, and their estimated bytes. */
export function sceneTextureMemory(scene: Object3D & { environment?: Texture | null; background?: unknown }): { count: number; bytes: number } {
  const found = new Map<string, Texture>();
  scene.traverseVisible((o) => {
    const mat = (o as { material?: Material | Material[] }).material;
    if (!mat) return;
    if (Array.isArray(mat)) mat.forEach((m) => texturesOf(m, found));
    else texturesOf(mat, found);
  });
  if (scene.environment) found.set(scene.environment.uuid, scene.environment);
  let bytes = 0;
  const counted = new Set<string>();
  for (const [id, t] of found) {
    bytes += registry.get(id) ?? estimateTextureBytes(t);
    counted.add(id);
  }
  for (const [id, b] of registry) if (!counted.has(id)) bytes += b;
  return { count: counted.size + [...registry.keys()].filter((id) => !counted.has(id)).length, bytes };
}

/** The overlay's numbers. `last` holds the counts of the last full frame (all passes). */
export function readRenderStats(
  frames: RingBuffer,
  last: { drawCalls: number; triangles: number; textures: number; textureMemoryBytes: number },
  programs: number,
): RenderStats {
  const ft = frames.values();
  const mean = ft.length ? ft.reduce((a, b) => a + b, 0) / ft.length : 0;
  return {
    fps: mean > 0 ? 1000 / mean : 0,
    frameP95: p95(ft),
    displayRate: displayRate(ft),
    drawCalls: last.drawCalls,
    triangles: last.triangles,
    textures: last.textures,
    textureMemoryBytes: last.textureMemoryBytes,
    programs,
  };
}

/** Shader programs the renderer holds. */
export function programCount(gl: WebGLRenderer): number {
  return gl.info.programs?.length ?? 0;
}
