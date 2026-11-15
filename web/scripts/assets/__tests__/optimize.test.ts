// Asset_Pipeline: byte-identical output across runs (15.9), exit 1 with an old toktx (15.3), and
// sources left untouched (15.10). Uses the fake toktx next to this file, which writes a valid KTX2
// container around the PNG it is given, so the tests do not need KTX-Software installed.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "../optimize.mjs");
const FAKE_BIN = join(HERE, "fake-toktx");

let dir = "";
const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const hashes = (d: string) => Object.fromEntries(walk(d).map((p) => [relative(d, p), sha(p)]));

/** A small textured grid (so LOD1 has something to simplify). */
async function fixture(path: string, seed: number) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const n = 9;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      pos.push(x / (n - 1), Math.sin(x + z + seed) * 0.05, z / (n - 1));
      uv.push(x / (n - 1), z / (n - 1));
    }
  for (let z = 0; z < n - 1; z++)
    for (let x = 0; x < n - 1; x++) {
      const i = z * n + x;
      idx.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
    }
  const raw = Buffer.alloc(64 * 64 * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * (seed + 3)) & 255;
  const png = await sharp(raw, { raw: { width: 64, height: 64, channels: 3 } }).png().toBuffer();
  const texture = doc.createTexture("color").setImage(new Uint8Array(png)).setMimeType("image/png");
  const material = doc.createMaterial("m").setBaseColorTexture(texture);
  const prim = doc
    .createPrimitive()
    .setAttribute("POSITION", doc.createAccessor().setType("VEC3").setArray(new Float32Array(pos)).setBuffer(buffer))
    .setAttribute("TEXCOORD_0", doc.createAccessor().setType("VEC2").setArray(new Float32Array(uv)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint16Array(idx)).setBuffer(buffer))
    .setMaterial(material);
  doc.createScene().addChild(doc.createNode("grid").setMesh(doc.createMesh("grid").addPrimitive(prim)));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, await new NodeIO().writeBinary(doc));
}

function run(out: string, version = "4.3.2") {
  return spawnSync(process.execPath, [SCRIPT, "--src", join(dir, "src"), "--out", out, "--manifest", join(dir, "manifest.json"), "--no-decoders"], {
    env: { ...process.env, TOKTX: "", PATH: `${FAKE_BIN}${delimiter}${process.env.PATH}`, FAKE_TOKTX_VERSION: version },
    encoding: "utf8",
  });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "polly-assets-test-"));
  await fixture(join(dir, "src/props/a.glb"), 1);
  await fixture(join(dir, "src/trees/b.glb"), 2);
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify({
      assets: [
        { src: "props/a.glb", kind: "prop", hero: false, textures: { color: 32, normal: 32, data: 32 } },
        { src: "trees/b.glb", kind: "vegetation", hero: false, textures: { color: 64, normal: 64, data: 64 } },
      ],
    }),
  );
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("asset pipeline", () => {
  it("writes byte-identical outputs on two runs and leaves the sources unchanged", () => {
    const sources = hashes(join(dir, "src"));
    const first = run(join(dir, "out1"));
    expect(first.status, first.stderr).toBe(0);
    const second = run(join(dir, "out2"));
    expect(second.status, second.stderr).toBe(0);
    const a = hashes(join(dir, "out1"));
    expect(Object.keys(a).sort()).toEqual(["props/a.glb", "trees/b.glb"]);
    expect(hashes(join(dir, "out2"))).toEqual(a);
    expect(hashes(join(dir, "src"))).toEqual(sources);
    expect(first.stdout).toMatch(/props\/a\.glb\s+file .* textures .* -> /);
  });

  it("writes KTX2 textures, meshopt geometry and MSFT_lod levels", async () => {
    const { json } = await new NodeIO().binaryToJSON(new Uint8Array(readFileSync(join(dir, "out1/trees/b.glb"))));
    expect(json.extensionsRequired).toEqual(expect.arrayContaining(["EXT_meshopt_compression", "KHR_texture_basisu"]));
    expect(json.asset.generator).toBe("polly asset pipeline 1");
    expect(json.images?.every((i: { mimeType: string }) => i.mimeType === "image/ktx2")).toBe(true);
    const root = json.nodes.find((n: { extensions?: { MSFT_lod?: unknown } }) => n.extensions?.MSFT_lod);
    // LOD1 and the impostor for vegetation.
    expect(root.extensions.MSFT_lod.ids).toHaveLength(2);
    expect(json.nodes[root.extensions.MSFT_lod.ids[1]].extras.impostor.views).toBe(8);
  });

  it("stops with exit code 1 and the install hint when toktx is older than 4.3.0", () => {
    const r = run(join(dir, "out-old"), "4.2.1");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("toktx >= 4.3.0 required. Install: brew install ktx-software");
  });
});
