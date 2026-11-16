// The interior's textures on disk: every map a material reads has a committed source image (the
// fallback), a KTX2 version and an index entry, and the KTX2 files are encoded from the current
// sources and settings (else run `pnpm textures`).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SCANNED } from "../../../src/office/interior/floorTextures";
import { hasKtx2 } from "../../../src/office/interior/interiorTextures";
import { SURFACE_MAPS } from "../../../src/office/interior/surfaces";
import INDEX from "../../../src/office/interior/textureIndex.json";
import { mapHash, TEXTURE_DIR, TEXTURES } from "../manifest.mjs";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const DIR = join(WEB, TEXTURE_DIR);
const index = INDEX as Record<string, { hash: string; ext: string }>;

/** Every map (key and source extension) the materials read. */
function referenced(): { key: string; ext: string }[] {
  const out: { key: string; ext: string }[] = [];
  for (const set of Object.values(SURFACE_MAPS)) {
    if (!set) continue;
    for (const map of ["diff", "nor", "rough"] as const) {
      const name = set[map];
      if (name) out.push({ key: `${name}_${map}`, ext: set.ext ?? "jpg" });
    }
  }
  for (const [finish, scan] of Object.entries(SCANNED)) {
    const maps = finish === "carpet" ? ["nor"] : scan.glossy ? ["diff", "nor", "rough"] : ["diff", "nor"];
    for (const map of maps) out.push({ key: `${scan.name}_${map}`, ext: scan.ext ?? "jpg" });
  }
  return out;
}

describe("interior texture files", () => {
  it("has a source, a KTX2 file and an index entry for every map the materials read", () => {
    for (const { key, ext } of referenced()) {
      expect(existsSync(join(DIR, `${key}.${ext}`)), `${key}.${ext}`).toBe(true);
      expect(hasKtx2(key), `${key} in textureIndex.json`).toBe(true);
      expect(index[key].ext, key).toBe(ext);
      // The KTX 2.0 file identifier.
      expect(readFileSync(join(DIR, `${key}.ktx2`)).subarray(1, 7).toString("latin1"), key).toBe("KTX 20");
    }
  });

  it("has KTX2 files encoded from the current sources and settings", () => {
    for (const entry of TEXTURES)
      for (const [map, ext] of Object.entries(entry.maps)) {
        const key = `${entry.name}_${map}`;
        expect(index[key]?.hash, `${key}: run pnpm textures`).toBe(mapHash(readFileSync(join(DIR, `${key}.${ext}`)), map));
      }
  });

  it("lists only what the manifest produces", () => {
    const produced = new Set(TEXTURES.flatMap((e) => Object.keys(e.maps).map((m) => `${e.name}_${m}`)));
    expect(Object.keys(index).filter((k) => !produced.has(k))).toEqual([]);
  });
});
