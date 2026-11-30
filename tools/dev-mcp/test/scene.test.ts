import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { checkAssets, flagsOf, onlyMatcher, ranked } from "../src/scene/assets.ts";
import { glbLayout, type GltfJson, gltfStats, imageSize, primitiveTriangles, readGlb } from "../src/scene/glb.ts";

/** A GLB file from JSON and a BIN chunk, padded as the spec says (JSON with spaces, BIN with zeros). */
function glb(json: object, bin = Buffer.alloc(0)): Buffer {
  const pad = (b: Buffer, fill: number) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const j = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const b = pad(bin, 0);
  const chunk = (data: Buffer, type: number) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(data.length, 0);
    h.writeUInt32LE(type, 4);
    return Buffer.concat([h, data]);
  };
  const body = Buffer.concat([chunk(j, 0x4e4f534a), ...(b.length ? [chunk(b, 0x004e4942)] : [])]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([head, body]);
}

const ktx2 = (w: number, h: number) => {
  const b = Buffer.alloc(80);
  Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32LE(w, 20);
  b.writeUInt32LE(h, 24);
  return b;
};

const tmp = mkdtempSync(join(tmpdir(), "polly-dev-scene-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("glb parsing", () => {
  it("counts triangles by mode, from indices or vertices", () => {
    const acc = [{ count: 30 }, { count: 12 }];
    expect(primitiveTriangles({ attributes: { POSITION: 0 } }, acc)).toBe(10);
    expect(primitiveTriangles({ indices: 1, attributes: { POSITION: 0 } }, acc)).toBe(4);
    expect(primitiveTriangles({ mode: 5, indices: 1, attributes: { POSITION: 0 } }, acc)).toBe(10);
    expect(primitiveTriangles({ mode: 1, attributes: { POSITION: 0 } }, acc)).toBe(0);
  });

  it("walks the default scene, times GPU instances, and counts each mesh once for unique", () => {
    const json: GltfJson = {
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [
        { children: [1, 2] },
        { mesh: 0 },
        { mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 2 } } } },
        { mesh: 1 }, // not in the scene: an MSFT_lod level, say
      ],
      meshes: [{ primitives: [{ indices: 1, attributes: { POSITION: 0 } }] }, { primitives: [{ attributes: { POSITION: 0 } }, { attributes: { POSITION: 0 } }] }],
      accessors: [{ count: 30 }, { count: 300 }, { count: 5 }],
      materials: [{}, {}],
      extensionsUsed: ["EXT_mesh_gpu_instancing"],
    };
    const s = gltfStats(json);
    expect(s.triangles).toBe(100 + 100 * 5);
    expect(s.uniqueTriangles).toBe(100 + 20);
    expect(s).toMatchObject({ meshes: 2, primitives: 3, materials: 2, nodes: 4, extensions: ["EXT_mesh_gpu_instancing"] });
  });

  it("reads picture sizes from PNG, JPEG, KTX2 and WebP heads", async () => {
    const png = await sharp({ create: { width: 37, height: 21, channels: 3, background: "#f00" } }).png().toBuffer();
    const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#0f0" } }).jpeg().toBuffer();
    const webp = await sharp({ create: { width: 30, height: 20, channels: 3, background: "#00f" } }).webp().toBuffer();
    const webpAlpha = await sharp({ create: { width: 33, height: 17, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } } }).webp({ lossless: true }).toBuffer();
    expect(imageSize(png)).toEqual({ width: 37, height: 21, format: "png" });
    expect(imageSize(jpeg)).toEqual({ width: 64, height: 48, format: "jpeg" });
    expect(imageSize(webp)).toEqual({ width: 30, height: 20, format: "webp" });
    expect(imageSize(webpAlpha)).toEqual({ width: 33, height: 17, format: "webp" });
    expect(imageSize(ktx2(2048, 1024))).toEqual({ width: 2048, height: 1024, format: "ktx2" });
    expect(imageSize(Buffer.from("not a picture at all, no"))).toBeNull();
  });

  it("reads a GLB file's layout, stats and embedded picture sizes", async () => {
    const png = await sharp({ create: { width: 512, height: 256, channels: 3, background: "#888" } }).png().toBuffer();
    const k = ktx2(1024, 1024);
    const bin = Buffer.concat([png, Buffer.alloc((4 - (png.length % 4)) % 4), k]);
    const json = {
      asset: { version: "2.0" },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ count: 9 }],
      images: [
        { bufferView: 0, mimeType: "image/png", name: "albedo" },
        { bufferView: 1, mimeType: "image/ktx2" },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: png.length },
        { buffer: 0, byteOffset: png.length + ((4 - (png.length % 4)) % 4), byteLength: k.length },
      ],
      buffers: [{ byteLength: bin.length }],
      textures: [{ source: 0 }, { extensions: { KHR_texture_basisu: { source: 1 } } }],
    };
    const file = glb(json, bin);
    const layout = glbLayout(file.subarray(0, 20), file.subarray(20 + file.readUInt32LE(12), 28 + file.readUInt32LE(12)));
    expect(layout.version).toBe(2);
    expect(layout.binLength).toBe(bin.length + ((4 - (bin.length % 4)) % 4));
    const path = join(tmp, "model.glb");
    writeFileSync(path, file);
    const info = readGlb(path);
    expect(info.stats.triangles).toBe(3);
    expect(info.imageSizes).toEqual([
      { width: 512, height: 256, format: "png", name: "albedo" },
      { width: 1024, height: 1024, format: "ktx2" },
    ]);
    expect(info.largestTexture).toMatchObject({ width: 1024, height: 1024, index: 1 });
    expect(() => glbLayout(Buffer.alloc(20))).toThrow(/not a GLB/);
  });
});

describe("asset_check", () => {
  it("matches only by substring or glob", () => {
    expect(onlyMatcher("desk")("interior/Office_Desk.glb")).toBe(true);
    expect(onlyMatcher("characters/*.glb")("characters/a.glb")).toBe(true);
    expect(onlyMatcher("characters/*.glb")("characters/anims/a.glb")).toBe(false);
    expect(onlyMatcher("**/a.glb")("characters/anims/a.glb")).toBe(true);
    expect(onlyMatcher("*.glb")("deep/x.glb")).toBe(true); // a bare glob also matches the file name
  });

  it("flags what the app loads, against the thresholds", () => {
    const t = { maxTriangles: 100, maxTexture: 1024, maxFileMB: 1, maxPrimitives: 4 };
    expect(flagsOf({ inManifest: false, opt: "missing", loads: "source" }, { triangles: 10, texture: null, bytes: 10 }, t)).toEqual(["not in manifest (pnpm assets skips it)"]);
    expect(flagsOf({ inManifest: true, opt: "stale", loads: "opt" }, { triangles: 101, texture: { width: 2048, height: 512 }, bytes: 3 * 1048576, primitives: 5 }, t)).toEqual([
      "optimized copy older than its source",
      "101 triangles > 100",
      "texture 2048x512 > 1024",
      "5 primitives (draw calls a copy) > 4",
      "3 MB file > 1 MB",
    ]);
    expect(flagsOf({ inManifest: true, opt: "fresh", loads: "opt" }, { triangles: 1, texture: null, bytes: 1 }, t)).toEqual([]);
  });

  it("finds models missing from the manifest, stale and missing copies, and orphans", () => {
    const web = join(tmp, "web");
    const models = join(web, "public", "models");
    const opt = join(web, "public", "models-opt");
    mkdirSync(join(models, "props"), { recursive: true });
    mkdirSync(join(opt, "props"), { recursive: true });
    mkdirSync(join(web, "scripts", "assets"), { recursive: true });
    const tri = glb({ scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ count: 300 }] });
    for (const f of ["fresh", "stale", "unlisted", "loose"]) writeFileSync(join(models, "props", `${f}.glb`), tri);
    writeFileSync(join(opt, "props", "fresh.glb"), tri);
    writeFileSync(join(opt, "props", "stale.glb"), tri);
    const old = new Date(Date.now() - 3600_000);
    utimesSync(join(opt, "props", "stale.glb"), old, old);
    writeFileSync(join(web, "scripts", "assets", "manifest.json"), JSON.stringify({ assets: ["fresh", "stale", "unlisted", "gone"].map((f) => ({ src: `props/${f}.glb`, kind: "prop" })) }));
    writeFileSync(join(opt, "index.json"), JSON.stringify({ files: ["props/fresh.glb", "props/stale.glb", "props/orphan.glb"] }));
    const r = checkAssets(web, { thresholds: { maxTriangles: 50 } });
    const by = Object.fromEntries(r.results.map((x) => [x.file.replace("props/", ""), x]));
    expect(by["fresh.glb"]).toMatchObject({ opt: "fresh", loads: "opt", triangles: 100, optTriangles: 100 });
    expect(by["stale.glb"]).toMatchObject({ opt: "stale", fix: "run `pnpm assets` in web/" });
    expect(by["unlisted.glb"]).toMatchObject({ opt: "missing", loads: "source", fix: "run `pnpm assets` in web/" });
    expect(by["loose.glb"]).toMatchObject({ inManifest: false });
    expect(by["loose.glb"].fix).toMatch(/manifest\.json/);
    expect(r).toMatchObject({ models: 4, notInManifest: 1, stale: 1, notOptimized: 1, overBudget: 4, manifestOnly: ["props/gone.glb"], orphanOpt: ["props/orphan.glb"] });
    expect(ranked(r.results)[0].flags.length).toBeGreaterThanOrEqual(2);
    expect(checkAssets(web, { only: "loose" }).checked).toBe(1);
  });
});
