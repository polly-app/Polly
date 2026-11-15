// Asset_Pipeline: converts every Source_Asset listed in manifest.json (web/public/models/) into an
// Optimized_Asset in web/public/models-opt/ with the same relative path:
//
//   dequantize, dedup, prune, weld  ->  LOD1 (meshopt simplify, MSFT_lod; not for skinned meshes)
//   -> impostor quad + metadata (vegetation and city)  ->  KTX2 textures per role (encoders.mjs)
//   -> EXT_meshopt_compression (level medium)  ->  deterministic GLB (sorted JSON keys)
//
// Incremental: `<out>/.cache.json` keeps, per asset, a key made of the source file's hash, its
// manifest entry, the encoder and its version, and the pipeline's own code. An asset whose key is
// unchanged and whose output exists is skipped, so a run with nothing to do takes seconds;
// `--force` re-encodes everything. `<out>/index.json` lists the optimized files, for the runtime.
// `--if-available` (used by `pnpm build`) prints one warning and exits 0 when toktx is missing, so
// the build goes on with the source models.
//
// Run with `pnpm assets` from web/. Options: `--only <substring>` limits the run to matching
// assets; `--src`, `--out` and `--manifest` override the folders (used by the tests); `--encoder`
// picks the KTX2 encoder (default and only one so far: toktx).
//
// Rules (Requirement 15): no network IO (NodeIO's network access stays off), source files are only
// read, every write goes to a temp file that is then renamed, and the same inputs with the same tool
// versions give byte-identical outputs (constant generator, fixed texture order, `--threads 1`).

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Extension, ExtensionProperty, NodeIO, PropertyType, RefList } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from "@gltf-transform/extensions";
import { dedup, dequantize, getBounds, listTextureSlots, meshopt, prune, quantize, reorder, simplifyPrimitive, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { encoderNamed, textureSettings } from "./encoders.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(HERE, "../..");
export const GENERATOR = "polly asset pipeline 1";
const LOD1 = { ratio: 0.25, error: 0.01 };

// ---------------------------------------------------------------------------------------------
// MSFT_lod: gltf-transform has no built-in support, so this small extension writes it. A node's
// lower levels of detail are detached nodes (not in the scene), listed in order of falling detail.

const MSFT_LOD = "MSFT_lod";

class Lod extends ExtensionProperty {
  static EXTENSION_NAME = MSFT_LOD;
  init() {
    this.extensionName = MSFT_LOD;
    this.propertyType = "Lod";
    this.parentTypes = [PropertyType.NODE];
  }
  getDefaults() {
    return Object.assign(super.getDefaults(), { levels: new RefList() });
  }
  addLevel(node) {
    return this.addRef("levels", node);
  }
  listLevels() {
    return this.listRefs("levels");
  }
}

export class MSFTLod extends Extension {
  static EXTENSION_NAME = MSFT_LOD;
  extensionName = MSFT_LOD;
  createLod() {
    return new Lod(this.document.getGraph());
  }
  read() {
    return this; // The pipeline only writes MSFT_lod.
  }
  write(context) {
    const nodes = context.jsonDoc.json.nodes ?? [];
    for (const node of this.document.getRoot().listNodes()) {
      const lod = node.getExtension(MSFT_LOD);
      if (!lod) continue;
      const def = nodes[context.nodeIndexMap.get(node)];
      def.extensions = def.extensions ?? {};
      def.extensions[MSFT_LOD] = { ids: lod.listLevels().map((n) => context.nodeIndexMap.get(n)) };
    }
    return this;
  }
}

// ---------------------------------------------------------------------------------------------
// Texture memory estimate (bytes on the GPU, with a 4/3 mip factor), as the Perf_Overlay counts it.

const MIPS = 4 / 3;
/** Bytes per texel after transcoding: UASTC to BC7/ASTC 4x4 is 1; ETC1S to ETC2 RGB is 0.5, RGBA 1. */
function texelBytes(mime, info) {
  if (mime !== "image/ktx2") return 4;
  return info?.mode === "etc1s" && !info.alpha ? 0.5 : 1;
}

function textureMemory(doc, infos = new Map()) {
  let bytes = 0;
  for (const t of doc.getRoot().listTextures()) {
    const size = t.getSize();
    if (size) bytes += size[0] * size[1] * texelBytes(t.getMimeType(), infos.get(t)) * MIPS;
  }
  return Math.round(bytes);
}

// ---------------------------------------------------------------------------------------------
// Texture roles and conversion.

/** `color` (base colour, emissive), `normal`, or `data` (metallic-roughness, occlusion, other). */
export function roleOf(slots) {
  if (slots.some((s) => s === "baseColorTexture" || s === "emissiveTexture" || s === "diffuseTexture")) return "color";
  if (slots.includes("normalTexture")) return "normal";
  return "data";
}

/** Largest power of two at or below `n`. */
const floorPow2 = (n) => 2 ** Math.floor(Math.log2(Math.max(1, n)));

/** Fits the source size into the manifest's maximum for the role, as powers of two (no upscaling). */
export function targetSize([w, h], max) {
  const scale = Math.min(1, max / Math.max(w, h));
  return [floorPow2(Math.round(w * scale)), floorPow2(Math.round(h * scale))];
}

async function convertTexture(texture, role, maxSize, hero, work, encoder) {
  const src = texture.getImage();
  const size = texture.getSize();
  const [w, h] = targetSize(size, maxSize);
  const img = sharp(Buffer.from(src), { limitInputPixels: false });
  const meta = await img.metadata();
  const alpha = role === "color" && meta.hasAlpha === true;
  // Lanczos3 downscale only when needed; PNG output is deterministic for the same input.
  const png = await (w !== size[0] || h !== size[1] ? img.resize(w, h, { kernel: "lanczos3", fit: "fill" }) : img)
    .png({ compressionLevel: 1 })
    .toBuffer();
  const id = createHash("sha256").update(png).update(role).update(String(hero)).digest("hex").slice(0, 16);
  const pngPath = join(work, `${id}.png`);
  const ktxPath = join(work, `${id}.ktx2`);
  await writeFile(pngPath, png);
  const settings = textureSettings(role, hero);
  await encoder.encode(pngPath, ktxPath, settings);
  const ktx = await readFile(ktxPath);
  texture.setImage(new Uint8Array(ktx)).setMimeType("image/ktx2").setURI("");
  return { mode: settings.mode, alpha };
}

/** Runs async jobs with at most `limit` in flight; results keep the input order. */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Level of detail.

function cloneSubtree(doc, node, meshFor) {
  const copy = doc.createNode(`${node.getName()}_lod1`).setTranslation(node.getTranslation()).setRotation(node.getRotation()).setScale(node.getScale());
  const mesh = node.getMesh();
  if (mesh) copy.setMesh(meshFor(mesh));
  for (const child of node.listChildren()) copy.addChild(cloneSubtree(doc, child, meshFor));
  return copy;
}

function simplifiedMesh(doc, mesh) {
  const out = doc.createMesh(`${mesh.getName()}_lod1`);
  for (const prim of mesh.listPrimitives()) {
    const p = prim.clone();
    for (const semantic of p.listSemantics()) p.setAttribute(semantic, p.getAttribute(semantic).clone());
    if (p.getIndices()) p.setIndices(p.getIndices().clone());
    simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ...LOD1 });
    out.addPrimitive(p);
  }
  return out;
}

/**
 * Puts the scene under one root node and gives it MSFT_lod levels: LOD1 (a simplified copy of the
 * whole subtree) and, for vegetation and city detail, LOD2 (one impostor quad, atlas baked at run
 * time because it depends on the Theme and the sun). Returns the triangle counts.
 */
function addLods(doc, kind, lodExt) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const tops = scene.listChildren();
  let root = tops[0];
  if (tops.length !== 1 || root.getMesh()) {
    root = doc.createNode("lod_root");
    for (const n of tops) {
      scene.removeChild(n);
      root.addChild(n);
    }
    scene.addChild(root);
  }
  const meshes = new Map();
  const meshFor = (m) => meshes.get(m) ?? meshes.set(m, simplifiedMesh(doc, m)).get(m);
  const lod1 = cloneSubtree(doc, root, meshFor);
  const lod = lodExt.createLod().addLevel(lod1);
  if (kind === "vegetation" || kind === "city") lod.addLevel(impostorNode(doc, root));
  root.setExtension(MSFT_LOD, lod);
}

function impostorNode(doc, root) {
  const { min, max } = getBounds(root);
  const width = Math.max(max[0] - min[0], max[2] - min[2]);
  const height = max[1] - min[1];
  const cx = (min[0] + max[0]) / 2;
  const cz = (min[2] + max[2]) / 2;
  const hw = width / 2;
  const buffer = doc.getRoot().listBuffers()[0];
  const position = doc
    .createAccessor("impostor_position")
    .setType("VEC3")
    .setArray(new Float32Array([-hw, 0, 0, hw, 0, 0, hw, height, 0, -hw, height, 0]))
    .setBuffer(buffer);
  const uv = doc
    .createAccessor("impostor_uv")
    .setType("VEC2")
    .setArray(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]))
    .setBuffer(buffer);
  const indices = doc.createAccessor("impostor_indices").setType("SCALAR").setArray(new Uint16Array([0, 1, 2, 0, 2, 3])).setBuffer(buffer);
  const prim = doc.createPrimitive().setAttribute("POSITION", position).setAttribute("TEXCOORD_0", uv).setIndices(indices);
  const round = (v) => Math.round(v * 1e4) / 1e4;
  return doc
    .createNode("impostor")
    .setTranslation([round(cx), round(min[1]), round(cz)])
    .setMesh(doc.createMesh("impostor").addPrimitive(prim))
    .setExtras({
      impostor: {
        // Camera-facing quad from the model's bounds; the runtime bakes the atlas per Theme.
        center: [round(cx), round((min[1] + max[1]) / 2), round(cz)],
        width: round(width),
        height: round(height),
        radius: round(Math.hypot(width, height) / 2),
        views: 8,
      },
    });
}

/** Triangles of LOD0 (meshes named `*_lod1` and the impostor are the lower levels). */
const triangles = (doc, lod = false) =>
  doc
    .getRoot()
    .listMeshes()
    .filter((m) => m.getName().endsWith("_lod1") === lod && m.getName() !== "impostor")
    .reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0), 0);

/**
 * `EXT_meshopt_compression` at level medium. Vegetation and city detail keep float positions:
 * `world/Trees.tsx` bakes each part's `matrixWorld` into a clone of the raw geometry, which a
 * normalized int16 position cannot hold. Their normals and UVs are still quantized.
 */
function geometryCompression(kind, hero) {
  // Hero assets are seen at arm's length: 16-bit positions, normals and UVs. At the default 14/10/12
  // bits a face at 0.6 m showed shading differences along the nose and brows (measured: mean
  // difference 0.51 vs 0.11 grey levels against the source, for ~5% larger files).
  if (hero) return [meshopt({ encoder: MeshoptEncoder, level: "medium", quantizePosition: 16, quantizeNormal: 16, quantizeTexcoord: 16 })];
  if (kind !== "vegetation" && kind !== "city") return [meshopt({ encoder: MeshoptEncoder, level: "medium" })];
  return [
    reorder({ encoder: MeshoptEncoder, target: "size" }),
    quantize({ pattern: /^(NORMAL|TEXCOORD|COLOR|JOINTS|WEIGHTS)(_\d+)?$/, patternTargets: /^(NORMAL|TEXCOORD|COLOR)(_\d+)?$/ }),
    (doc) => {
      doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
    },
  ];
}

// ---------------------------------------------------------------------------------------------
// Deterministic GLB: re-pack the writer's output with recursively sorted JSON keys.

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}

export function sortGlbJson(glb) {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)));
  json.asset = { ...json.asset, generator: GENERATOR };
  const rest = glb.subarray(20 + jsonLength);
  let text = new TextEncoder().encode(JSON.stringify(sortKeys(json)));
  const pad = (4 - (text.length % 4)) % 4;
  const padded = new Uint8Array(text.length + pad).fill(0x20);
  padded.set(text);
  text = padded;
  const out = new Uint8Array(12 + 8 + text.length + rest.length);
  const o = new DataView(out.buffer);
  o.setUint32(0, 0x46546c67, true);
  o.setUint32(4, 2, true);
  o.setUint32(8, out.length, true);
  o.setUint32(12, text.length, true);
  o.setUint32(16, 0x4e4f534a, true);
  out.set(text, 20);
  out.set(rest, 20 + text.length);
  return out;
}

// ---------------------------------------------------------------------------------------------

function parseArgs(argv) {
  const opts = { force: false, ifAvailable: false, encoder: "toktx", skipTextures: false, only: null, src: join(WEB, "public/models"), out: join(WEB, "public/models-opt"), manifest: join(HERE, "manifest.json"), decoders: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--only") opts.only = argv[++i];
    else if (a === "--src") opts.src = resolve(argv[++i]);
    else if (a === "--out") opts.out = resolve(argv[++i]);
    else if (a === "--manifest") opts.manifest = resolve(argv[++i]);
    else if (a === "--no-decoders") opts.decoders = false;
    else if (a === "--encoder") opts.encoder = argv[++i];
    else if (a === "--force") opts.force = true;
    else if (a === "--if-available") opts.ifAvailable = true;
    // Debug only: geometry steps without KTX2 (WebP kept) to check quantization and LODs while
    // toktx is unavailable. Its output must never be committed to models-opt/.
    else if (a === "--skip-textures") opts.skipTextures = true;
  }
  return opts;
}

/** Copies the BasisU transcoder from three.js into public/basis/, so the build serves it. */
async function copyDecoders() {
  const from = join(WEB, "node_modules/three/examples/jsm/libs/basis");
  const to = join(WEB, "public/basis");
  await mkdir(to, { recursive: true });
  for (const f of ["basis_transcoder.js", "basis_transcoder.wasm"]) await copyFile(join(from, f), join(to, f));
}

async function writeAtomic(path, bytes) {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, bytes);
  await rename(tmp, path);
}

const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;

/** Hash of the pipeline's own code: a change to any step re-encodes everything. */
async function pipelineHash() {
  const h = createHash("sha256").update(GENERATOR);
  for (const f of ["optimize.mjs", "encoders.mjs", "toktx.mjs"]) h.update(await readFile(join(HERE, f)));
  return h.digest("hex");
}

function sortedJson(v) {
  return JSON.stringify(sortKeys(v));
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return fallback;
  }
}

async function optimizeOne(io, entry, opts, work, encoder, srcBytes) {
  const doc = await io.readBinary(new Uint8Array(srcBytes));
  doc.getRoot().getAsset().generator = GENERATOR;
  const before = { size: srcBytes.length, tex: textureMemory(doc), tris: triangles(doc) };

  await doc.transform(dequantize(), dedup(), prune({ keepLeaves: true, keepSolidTextures: true }), weld());

  const skinned = doc.getRoot().listSkins().length > 0;
  const hasMesh = doc.getRoot().listMeshes().length > 0;
  if (!skinned && hasMesh) addLods(doc, entry.kind, doc.createExtension(MSFTLod));

  // Textures in document order (stable), converted in parallel; each toktx runs single-threaded.
  const textures = opts.skipTextures ? [] : doc.getRoot().listTextures();
  if (textures.length) doc.createExtension(KHRTextureBasisu).setRequired(true);
  const infos = new Map();
  const results = await pool(textures, Math.max(1, cpus().length - 1), (t) => {
    const role = roleOf(listTextureSlots(t));
    const max = entry.textures?.[role] ?? 1024;
    return convertTexture(t, role, max, entry.hero === true, work, encoder);
  });
  textures.forEach((t, i) => infos.set(t, results[i]));
  if (textures.length) for (const ext of doc.getRoot().listExtensionsUsed()) if (ext.extensionName === "EXT_texture_webp") ext.dispose();

  await doc.transform(...geometryCompression(entry.kind, entry.hero === true));

  const glb = sortGlbJson(await io.writeBinary(doc));
  const outPath = join(opts.out, entry.src);
  await writeAtomic(outPath, glb);
  const after = { size: glb.length, tex: textureMemory(doc, infos), tris: triangles(doc), lod1: triangles(doc, true) };
  return { src: entry.src, before, after };
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.skipTextures && opts.out === join(WEB, "public/models-opt")) {
    console.error("--skip-textures output must not go to public/models-opt; pass --out");
    process.exit(1);
  }
  const encoder = encoderNamed(opts.encoder);
  if (opts.ifAvailable && !opts.skipTextures && !(await encoder.available())) {
    console.warn(`[assets] warning: ${opts.encoder} >= 4.3.0 not found; the build uses the source models. See web/scripts/assets/README.md.`);
    return [];
  }
  const toktx = opts.skipTextures ? "textures skipped (debug)" : await encoder.require();
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  await MeshoptSimplifier.ready;
  const io = new NodeIO()
    .registerExtensions([...ALL_EXTENSIONS, MSFTLod])
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

  const manifest = JSON.parse(await readFile(opts.manifest, "utf8"));
  const entries = manifest.assets.filter((a) => !opts.only || a.src.includes(opts.only)).sort((a, b) => (a.src < b.src ? -1 : 1));
  if (opts.decoders) await copyDecoders();
  console.log(`${toktx}; ${entries.length} assets -> ${opts.out}`);

  const cachePath = join(opts.out, ".cache.json");
  const cache = opts.force ? {} : await readJson(cachePath, {});
  const codeHash = await pipelineHash();
  const keyOf = (entry, bytes) =>
    createHash("sha256").update(codeHash).update(toktx).update(opts.encoder).update(String(opts.skipTextures)).update(sortedJson(entry)).update(bytes).digest("hex");
  /** Saves the cache and the index after every asset, so an interrupted run keeps its progress. */
  const save = async () => {
    await writeAtomic(cachePath, `${sortedJson(cache)}\n`);
    const index = manifest.assets.map((a) => a.src).filter((src) => cache[src] && existsSync(join(opts.out, src))).sort();
    await writeAtomic(join(opts.out, "index.json"), `${JSON.stringify({ generator: GENERATOR, files: index })}\n`);
  };

  const work = await mkdtemp(join(tmpdir(), "polly-assets-"));
  const rows = [];
  let skipped = 0;
  try {
    for (const entry of entries) {
      try {
        const srcBytes = await readFile(join(opts.src, entry.src));
        const key = keyOf(entry, srcBytes);
        if (cache[entry.src] === key && existsSync(join(opts.out, entry.src))) {
          skipped++;
          continue;
        }
        const r = await optimizeOne(io, entry, opts, work, encoder, srcBytes);
        cache[entry.src] = key;
        await save();
        rows.push(r);
        console.log(
          `${r.src.padEnd(44)} file ${mb(r.before.size).padStart(9)} -> ${mb(r.after.size).padStart(9)}   textures ${mb(r.before.tex).padStart(9)} -> ${mb(r.after.tex).padStart(9)}   tris ${r.before.tris} (LOD1 ${r.after.lod1 || "-"})`,
        );
      } catch (e) {
        console.error(`Failed on ${entry.src}:`, e);
        process.exit(1);
      }
    }
    await save();
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  if (skipped) console.log(`${skipped} unchanged (cached), ${rows.length} encoded`);
  const sum = (k, f) => rows.reduce((a, r) => a + r[k][f], 0);
  console.log(`total: file ${mb(sum("before", "size"))} -> ${mb(sum("after", "size"))}, texture memory ${mb(sum("before", "tex"))} -> ${mb(sum("after", "tex"))}`);
  return rows;
}

// Run when called as a script (not when imported by the tests).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

