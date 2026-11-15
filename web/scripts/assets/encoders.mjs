// KTX2 encoders for the Asset_Pipeline, as a swappable step.
//
// `textureSettings(role, hero)` says what each texture role needs, independent of the tool:
// mode (UASTC or ETC1S), transfer function, quality, RDO and Zstandard supercompression. An encoder
// turns those settings into its own options. Each encoder is { name, require(), encode(png, out, s) }:
// `require()` checks the tool is usable (exits 1 with an install hint if not) and returns a version
// string; `encode` writes one KTX2 file with a full mip chain.
//
// Only `toktx` (KTX-Software >= 4.3) is implemented. A WebAssembly encoder (for example the
// `ktx2-encoder` package: isUASTC, qualityLevel, compressionLevel, uastcLDRQualityLevel, enableRDO,
// rdoQualityLevel, needSupercompression, isPerceptual, isSetKTX2SRGBTransferFunc, generateMipmap)
// maps onto the same settings; adding it means one more entry in ENCODERS.

import { toktxEncoder } from "./toktx.mjs";

/**
 * Settings per texture role. Hero colour uses UASTC so faces and cloth keep their detail; other
 * colour textures use the smaller ETC1S. Normal and data textures are linear UASTC with light RDO.
 * There is no normal-map swizzle: three.js reads normal maps as RGB.
 */
export function textureSettings(role, hero) {
  if (role === "color") {
    return hero
      ? { mode: "uastc", srgb: true, uastcQuality: 2, rdo: null, zstd: 19 }
      : { mode: "etc1s", srgb: true, etc1sQuality: 192, etc1sEffort: 4 };
  }
  return { mode: "uastc", srgb: false, uastcQuality: 2, rdo: 1, zstd: 19 };
}

export const ENCODERS = { toktx: toktxEncoder };

export function encoderNamed(name) {
  const encoder = ENCODERS[name];
  if (!encoder) {
    console.error(`Unknown encoder "${name}". Available: ${Object.keys(ENCODERS).join(", ")}`);
    process.exit(1);
  }
  return encoder;
}
