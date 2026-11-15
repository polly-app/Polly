// Texture memory estimates. Pure: no React, no three.js.

/** GPU storage formats the scene uses, after any BasisU transcode. */
export type GpuFormat = "bc7" | "astc4x4" | "etc2-rgb" | "etc2-rgba" | "rgba8" | "rgba16f" | "rgba32f";

/** Bytes per texel of each format. Block formats: bytes per 4x4 block / 16. */
export const BYTES_PER_TEXEL: Record<GpuFormat, number> = {
  bc7: 1,
  astc4x4: 1,
  "etc2-rgb": 0.5,
  "etc2-rgba": 1,
  rgba8: 4,
  rgba16f: 8,
  rgba32f: 16,
};

/** A full mip chain adds a third on top of the base level. */
export const MIP_FACTOR = 4 / 3;

/** Estimated GPU bytes for a 2D texture. */
export function textureBytes(width: number, height: number, format: GpuFormat, mips: boolean): number {
  if (!(width > 0) || !(height > 0)) return 0;
  return Math.ceil(width * height * BYTES_PER_TEXEL[format] * (mips ? MIP_FACTOR : 1));
}
