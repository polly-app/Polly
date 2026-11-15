// `toktx` from KTX-Software: the version gate and the per-role encode flags of the Asset_Pipeline.
//
// Flags follow design.md "Asset_Pipeline", with one change: `--normal_mode` is left out. It stores
// a normal map as two channels (X in RGB, Y in A), which three.js's normal-map shader does not read,
// so it would light every character wrong. Normal maps are encoded as plain linear UASTC instead.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export const REQUIRED = [4, 3, 0];
export const REQUIRED_TEXT = "toktx >= 4.3.0 required. Install: brew install ktx-software";

/** Parses "toktx v4.3.2" (or "v4.3.0~1", "4.4.0-rc1") into [major, minor, patch]; null if none. */
export function parseVersion(text) {
  const m = /v?(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(text));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}

export function versionOk(v) {
  if (!v) return false;
  for (let i = 0; i < 3; i++) {
    if (v[i] > REQUIRED[i]) return true;
    if (v[i] < REQUIRED[i]) return false;
  }
  return true;
}

/** The version string of the `toktx` on PATH, or null when it is missing. */
export async function toktxVersion(bin = "toktx") {
  try {
    const { stdout, stderr } = await run(bin, ["--version"]);
    return `${stdout}${stderr}`.trim();
  } catch (e) {
    // Some builds print the version and exit non-zero.
    const out = `${e?.stdout ?? ""}${e?.stderr ?? ""}`.trim();
    return out && parseVersion(out) ? out : null;
  }
}

/** Exits with code 1 and the install hint unless `toktx` >= 4.3.0 is on PATH. Returns the version text. */
export async function requireToktx() {
  const text = await toktxVersion();
  if (!versionOk(parseVersion(text))) {
    console.error(text ? `Found ${text}. ${REQUIRED_TEXT}` : REQUIRED_TEXT);
    process.exit(1);
  }
  return text;
}

/**
 * Encode flags per texture role. `color` covers base colour and emissive (sRGB); `normal` and
 * `data` (metallic-roughness, occlusion) are linear. Hero colour uses UASTC so faces and cloth keep
 * their detail; other colour textures use the smaller ETC1S.
 */
export function flagsFor(role, hero) {
  const common = ["--t2", "--genmipmap", "--threads", "1"];
  if (role === "color") {
    return hero
      ? [...common, "--encode", "uastc", "--uastc_quality", "2", "--zcmp", "19", "--assign_oetf", "srgb"]
      : [...common, "--encode", "etc1s", "--clevel", "4", "--qlevel", "192", "--assign_oetf", "srgb"];
  }
  return [...common, "--encode", "uastc", "--uastc_quality", "2", "--uastc_rdo_l", "1", "--zcmp", "19", "--assign_oetf", "linear"];
}

/** Encodes one PNG to KTX2. */
export async function encode(pngPath, ktx2Path, role, hero) {
  await run("toktx", [...flagsFor(role, hero), ktx2Path, pngPath], { maxBuffer: 1 << 26 });
}
