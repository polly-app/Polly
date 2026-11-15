// The interior's tiling textures as GPU-compressed KTX2 (Basis Universal), with the source images
// as the fallback. `scripts/textures/build.mjs` encodes them and writes `textureIndex.json`, which
// says which KTX2 files exist, their content hash and each map's mean colour.
//
// A texture is handed out at once, as a 1x1 placeholder in the map's mean colour, and keeps its
// identity when the real data arrives: the placeholder takes over the transcoded mip chain (or,
// as the fallback, the decoded source image). Materials therefore have every map from the moment
// they are built, so the shader programs compiled by the prewarm are the ones used later, and no
// material or clone ever needs updating. Transcoding runs in KTX2Loader's Web Workers; the upload
// of a compressed mip chain is a few hundred kilobytes and happens as soon as it arrives (see
// `setInteriorTextureRenderer`), not on the first frame that shows it.
//
// `?noktx2` in the URL forces the fallback, to check it.

import {
  CompressedTexture,
  type CompressedPixelFormat,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  type PixelFormat,
  RGBAFormat,
  SRGBColorSpace,
  type TextureDataType,
  TextureSource,
  UnsignedByteType,
  type WebGLRenderer,
} from "three";
import INDEX from "./textureIndex.json";

type IndexEntry = { hash: string; ext: string; size: number; mean: number[]; bytes: number };
const index = INDEX as Record<string, IndexEntry>;

const base = (import.meta.env?.BASE_URL ?? "./").replace(/\/?$/, "/");
const DIR = `${base}textures/interior/`;

const forceFallback = () => typeof location !== "undefined" && new URLSearchParams(location.search).has("noktx2");

/** `…/textures/interior/oak_veneer_01_diff.jpg` → `oak_veneer_01_diff`. */
export function textureKey(url: string): string {
  const file = url.slice(url.lastIndexOf("/") + 1);
  return file.replace(/\.[^.]*$/, "");
}

/** Whether a source has a KTX2 version (from the generated index). */
export const hasKtx2 = (key: string): boolean => key in index;

/** The colour a map shows until its data arrives: its mean, or a neutral value for its role. */
function placeholderColor(key: string): number[] {
  const mean = index[key]?.mean;
  if (mean) return mean;
  if (key.endsWith("_nor")) return [128, 128, 255];
  if (key.endsWith("_rough")) return [200, 200, 200];
  return [180, 180, 180];
}

let renderer: WebGLRenderer | null = null;
const arrived = new Set<CompressedTexture>();

/**
 * Gives the module the renderer, so textures are uploaded the moment their data arrives (and the
 * ones that already did are uploaded now) instead of on the first frame that draws them.
 */
export function setInteriorTextureRenderer(gl: WebGLRenderer): void {
  renderer = gl;
  for (const t of arrived) gl.initTexture(t);
  arrived.clear();
}

/** Puts new pixel data into a texture without changing its identity (or any material using it). */
function adopt(t: CompressedTexture, mipmaps: CompressedTexture["mipmaps"], width: number, height: number, format: PixelFormat | CompressedPixelFormat, type: TextureDataType, generateMipmaps: boolean): void {
  // Frees the placeholder's GPU texture: three.js builds a new one, of the new size and format,
  // on the next upload (immutable texture storage cannot be resized in place).
  t.dispose();
  t.source = new TextureSource({ width, height });
  t.mipmaps = mipmaps;
  t.format = format as CompressedPixelFormat;
  t.type = type;
  t.generateMipmaps = generateMipmaps;
  t.needsUpdate = true;
  if (renderer) renderer.initTexture(t);
  else arrived.add(t);
}

let warned = false;
function warnOnce(url: string, error: unknown) {
  if (warned) return;
  warned = true;
  console.warn(`[textures] could not use ${url}; loading the source images instead.`, error);
}

/** The source image, flipped (as TextureLoader would upload it) and read back as RGBA bytes. */
async function decodeSource(url: string): Promise<{ data: Uint8Array; width: number; height: number }> {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2D context");
  ctx.translate(0, canvas.height);
  ctx.scale(1, -1);
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { data: new Uint8Array(pixels.data.buffer), width: canvas.width, height: canvas.height };
}

async function fill(t: CompressedTexture, sourceUrl: string, key: string): Promise<void> {
  const entry = index[key];
  if (entry && !forceFallback()) {
    const url = `${DIR}${key}.ktx2?v=${entry.hash}`;
    try {
      const { loadKtx2 } = await import("../characters/loaders");
      const k = await loadKtx2(url);
      adopt(t, k.mipmaps ?? [], k.image.width, k.image.height, k.format, k.type, false);
      k.dispose();
      return;
    } catch (e) {
      warnOnce(url, e);
    }
  }
  const img = await decodeSource(sourceUrl);
  adopt(t, [img], img.width, img.height, RGBAFormat, UnsignedByteType, true);
}

/**
 * A texture for a source image under `textures/interior/`, filled from its KTX2 version when there
 * is one (and the transcoder works here), else from the image itself. Browser only. The caller
 * sets wrapping, repeat and anisotropy; colour maps pass `color` for the sRGB transfer function.
 */
export function interiorTexture(sourceUrl: string, color: boolean): CompressedTexture {
  const key = textureKey(sourceUrl);
  const [r, g, b] = placeholderColor(key);
  const t = new CompressedTexture([{ data: new Uint8Array([r, g, b, 255]), width: 1, height: 1 }], 1, 1, RGBAFormat as unknown as CompressedPixelFormat, UnsignedByteType);
  t.name = key;
  t.userData.url = sourceUrl;
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  void fill(t, sourceUrl, key).catch((e) => console.warn(`[textures] could not load ${sourceUrl}`, e));
  return t;
}
