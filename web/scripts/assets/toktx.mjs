// `toktx` from KTX-Software: the version gate and the encoder for the Asset_Pipeline (see encoders.mjs).
//
// Flags follow design.md "Asset_Pipeline", with one change: `--normal_mode` is left out. It stores
// a normal map as two channels (X in RGB, Y in A), which three.js's normal-map shader does not read,
// so it would light every character wrong. Normal maps are encoded as plain linear UASTC instead.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/**
 * The toktx binary: `$TOKTX` if set, else `toktx` on PATH. Without Homebrew (no formula on some
 * Macs), unpack the official Khronos release instead of installing it; see README.md here.
 */
export const toktxBin = () => process.env.TOKTX || "toktx";

export const REQUIRED = [4, 3, 0];
export const REQUIRED_TEXT = "toktx >= 4.3.0 required. Install: brew install ktx-software (or set TOKTX, see scripts/assets/README.md)";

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
export async function toktxVersion(bin = toktxBin()) {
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

/** toktx flags for the tool-independent settings of encoders.mjs. Always single-threaded (determinism). */
export function flagsFor(settings) {
  const common = ["--t2", "--genmipmap", "--threads", "1", "--assign_oetf", settings.srgb ? "srgb" : "linear"];
  if (settings.mode === "etc1s") {
    return [...common, "--encode", "etc1s", "--clevel", String(settings.etc1sEffort), "--qlevel", String(settings.etc1sQuality)];
  }
  const rdo = settings.rdo == null ? [] : ["--uastc_rdo_l", String(settings.rdo)];
  const zstd = settings.zstd == null ? [] : ["--zcmp", String(settings.zstd)];
  return [...common, "--encode", "uastc", "--uastc_quality", String(settings.uastcQuality), ...rdo, ...zstd];
}

export const toktxEncoder = {
  name: "toktx",
  require: requireToktx,
  /** The version text when a usable toktx (>= 4.3.0) is found, else null. Never exits. */
  async available() {
    const text = await toktxVersion();
    return versionOk(parseVersion(text)) ? text : null;
  },
  /** Encodes one PNG to KTX2. */
  async encode(pngPath, ktx2Path, settings) {
    await run(toktxBin(), [...flagsFor(settings), ktx2Path, pngPath], { maxBuffer: 1 << 26 });
  },
};
