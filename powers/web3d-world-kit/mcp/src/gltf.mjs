// glTF / GLB inspection and optimization with gltf-transform. No network IO.

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import { promisify } from "node:util";
import { Logger, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, getBounds, listTextureSlots, meshopt, prune, simplify, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { MODEL_BUDGETS } from "./budgets.mjs";

const run = promisify(execFile);
const MIPS = 4 / 3;
// gltf-transform logs to the console; MCP owns stdout, so only warnings, and on stderr.
const QUIET = new Logger(Logger.Verbosity.WARN);

let ioPromise = null;
export function io() {
  ioPromise ??= (async () => {
    await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
    return new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
  })();
  return ioPromise;
}

const r = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

function primitiveTriangles(prim) {
  const mode = prim.getMode();
  const n = prim.getIndices()?.getCount() ?? prim.getAttribute("POSITION")?.getCount() ?? 0;
  if (mode === 4) return Math.floor(n / 3); // TRIANGLES
  if (mode === 5 || mode === 6) return Math.max(0, n - 2); // STRIP, FAN
  return 0; // points and lines
}

/** Bytes per texel on the GPU after upload. KTX2 transcodes to a 1 B/texel block format (0.5 for ETC1S without alpha, ignored here). */
const texelBytes = (mime) => (mime === "image/ktx2" ? 1 : 4);

function textureRows(doc) {
  return doc
    .getRoot()
    .listTextures()
    .map((t) => {
      const size = t.getSize() ?? [0, 0];
      const slots = listTextureSlots(t);
      return {
        name: t.getName() || t.getURI() || "(unnamed)",
        mime: t.getMimeType(),
        width: size[0],
        height: size[1],
        slots,
        fileKB: r((t.getImage()?.byteLength ?? 0) / 1024, 1),
        gpuMB: r((size[0] * size[1] * texelBytes(t.getMimeType()) * MIPS) / 1048576, 2),
      };
    });
}

/** Everything worth knowing about one model before it goes into a scene. */
export async function inspect(path, kind = "prop") {
  const doc = await (await io()).read(path);
  doc.setLogger(QUIET);
  const root = doc.getRoot();
  const file = await stat(path);
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const used = new Set(root.listExtensionsUsed().map((e) => e.extensionName));

  // Triangles as drawn: walk the scene so a mesh used by three nodes counts three times.
  let drawn = 0;
  let instancedNodes = 0;
  const meshUses = new Map();
  scene?.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const inst = node.getExtension("EXT_mesh_gpu_instancing");
    const copies = inst ? (inst.listAttributes()[0]?.getCount() ?? 1) : 1;
    if (inst) instancedNodes++;
    const tris = mesh.listPrimitives().reduce((s, p) => s + primitiveTriangles(p), 0);
    drawn += tris * copies;
    meshUses.set(mesh, (meshUses.get(mesh) ?? 0) + copies);
  });
  const meshes = root.listMeshes().map((m) => ({
    name: m.getName() || "(unnamed)",
    primitives: m.listPrimitives().length,
    triangles: m.listPrimitives().reduce((s, p) => s + primitiveTriangles(p), 0),
    uses: meshUses.get(m) ?? 0,
    morphTargets: Math.max(0, ...m.listPrimitives().map((p) => p.listTargets().length)),
  }));
  const primitives = meshes.reduce((s, m) => s + m.primitives * Math.max(1, m.uses), 0);

  const materials = root.listMaterials().map((m) => ({
    name: m.getName() || "(unnamed)",
    alphaMode: m.getAlphaMode(),
    doubleSided: m.getDoubleSided(),
    transmission: !!m.getExtension("KHR_materials_transmission"),
    unlit: !!m.getExtension("KHR_materials_unlit"),
    baseColor: m.getBaseColorFactor().map((v) => r(v, 3)),
    metallic: r(m.getMetallicFactor(), 2),
    roughness: r(m.getRoughnessFactor(), 2),
  }));

  const textures = textureRows(doc);
  const bounds = scene ? getBounds(scene) : { min: [0, 0, 0], max: [0, 0, 0] };
  const size = bounds.max.map((v, i) => r(v - bounds.min[i]));
  const center = bounds.max.map((v, i) => r((v + bounds.min[i]) / 2));
  const largest = Math.max(...size);

  const report = {
    file: path,
    fileMB: r(file.size / 1048576, 2),
    triangles: drawn,
    vertices: root.listAccessors().length ? root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getAttribute("POSITION")?.getCount() ?? 0), 0), 0) : 0,
    meshes: meshes.length,
    primitives,
    drawCallsEstimate: primitives,
    nodes: root.listNodes().length,
    instancedNodes,
    materials,
    textures,
    textureGpuMB: r(textures.reduce((s, t) => s + t.gpuMB, 0), 2),
    sizeMeters: size,
    center,
    pivot: {
      bottomY: r(bounds.min[1]),
      onFloor: Math.abs(bounds.min[1]) < 0.01,
      centredXZ: Math.abs(center[0]) < 0.05 * largest && Math.abs(center[2]) < 0.05 * largest,
    },
    skins: root.listSkins().length,
    animations: root.listAnimations().map((a) => a.getName() || "(unnamed)"),
    extensions: [...used].sort(),
    meshList: meshes.sort((a, b) => b.triangles * Math.max(1, b.uses) - a.triangles * Math.max(1, a.uses)).slice(0, 15),
  };
  report.warnings = warningsFor(report, kind);
  return report;
}

function warningsFor(rep, kind) {
  const b = MODEL_BUDGETS[kind] ?? MODEL_BUDGETS.prop;
  const w = [];
  if (rep.triangles > b.triangles * 20) w.push(`${rep.triangles} triangles is far over a ${kind} budget (${b.triangles}). Reject it or use it only as a style reference; decimating this much ruins it.`);
  else if (rep.triangles > b.triangles) w.push(`${rep.triangles} triangles is over the ${kind} budget (${b.triangles}). Decimate or simplify.`);
  const big = rep.textures.filter((t) => Math.max(t.width, t.height) > b.texture);
  if (big.length) w.push(`${big.length} texture(s) larger than ${b.texture} px: ${big.map((t) => `${t.name} ${t.width}x${t.height}`).join(", ")}.`);
  if (rep.fileMB > b.fileMB) w.push(`File is ${rep.fileMB} MB, over ${b.fileMB} MB for a ${kind}.`);
  if (rep.textures.some((t) => t.mime !== "image/ktx2") && rep.textures.length) w.push("Textures are not KTX2: they upload at 4 bytes a texel. Compress to KTX2 once, from the best source.");
  if (!rep.extensions.includes("EXT_meshopt_compression") && !rep.extensions.includes("KHR_draco_mesh_compression")) w.push("Geometry is not compressed (no meshopt).");
  if (rep.materials.some((m) => m.transmission)) w.push("Uses KHR_materials_transmission: three.js adds a whole extra scene pass for it. Use a standard material with env reflections instead.");
  const blend = rep.materials.filter((m) => m.alphaMode === "BLEND");
  if (blend.length) w.push(`${blend.length} see-through (BLEND) material(s): ${blend.map((m) => m.name).join(", ")}. Sorting and overdraw cost; use MASK (alpha test) for leaves, hair and fences.`);
  const largest = Math.max(...rep.sizeMeters);
  if (largest > 50 && kind !== "building") w.push(`Largest side is ${largest} m: probably centimetres. Scale by 0.01 from a known real size.`);
  if (largest > 0 && largest < 0.02) w.push(`Largest side is ${largest} m: probably too small (units?).`);
  if (!rep.pivot.onFloor && kind !== "building") w.push(`Bottom sits at y=${rep.pivot.bottomY}, not 0: it will float or sink. Move the origin to the base.`);
  if (!rep.pivot.centredXZ) w.push("Origin is not centred on X/Z: rotations will swing it around.");
  if (rep.materials.length > 8) w.push(`${rep.materials.length} materials: merge into a few named ones (fewer draw calls, easy swaps by name).`);
  return w;
}

// --- Optimize -----------------------------------------------------------------------------------

function roleOf(slots) {
  if (slots.some((s) => s === "baseColorTexture" || s === "emissiveTexture" || s === "diffuseTexture")) return "color";
  if (slots.includes("normalTexture")) return "normal";
  return "data";
}

const floorPow2 = (n) => 2 ** Math.floor(Math.log2(Math.max(1, n)));

function toktxArgs(role, hero) {
  const srgb = role === "color";
  const common = ["--t2", "--genmipmap", "--threads", "1", "--assign_oetf", srgb ? "srgb" : "linear"];
  if (role === "color" && !hero) return [...common, "--encode", "etc1s", "--clevel", "4", "--qlevel", "192"];
  const rdo = role === "data" || (role === "normal" && !hero) ? ["--uastc_rdo_l", "1"] : [];
  return [...common, "--encode", "uastc", "--uastc_quality", "2", ...rdo, "--zcmp", "19"];
}

export async function toktxVersion() {
  const bin = process.env.TOKTX || "toktx";
  try {
    const { stdout, stderr } = await run(bin, ["--version"]);
    return (stdout || stderr).trim();
  } catch {
    return null;
  }
}

/**
 * dedup, prune, weld, optional simplify, textures resized to powers of two and encoded once
 * (KTX2 via toktx, or WebP), meshopt geometry compression. Never instances (baked instancing
 * turned chairs into "stacked drums"), never double-compresses an already compressed texture.
 */
export async function optimize(input, output, opts = {}) {
  const { textures = "ktx2", maxTexture = 2048, hero = false, simplifyRatio = null, simplifyError = 0.001 } = opts;
  const before = await inspect(input, opts.kind);
  const doc = await (await io()).read(input);
  doc.setLogger(QUIET);
  const notes = [];
  await doc.transform(dedup(), prune(), weld());
  if (simplifyRatio != null) {
    if (doc.getRoot().listSkins().length) notes.push("Skipped simplify: the model is skinned (simplify can tear skinned meshes).");
    else await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: simplifyRatio, error: simplifyError }));
  }

  let mode = textures;
  if (mode === "ktx2" && !(await toktxVersion())) {
    mode = "webp";
    notes.push("toktx was not found (install KTX-Software from Khronos; set TOKTX to its path). Used WebP instead: smaller files, but 4 bytes a texel on the GPU.");
  }
  if (mode !== "keep") {
    const work = await mkdtemp(join(tmpdir(), "w3d-tex-"));
    try {
      let i = 0;
      for (const t of doc.getRoot().listTextures()) {
        const mime = t.getMimeType();
        if (mime === "image/ktx2") {
          notes.push(`Kept ${t.getName() || "a texture"} as KTX2 (already compressed; compressing twice loses detail).`);
          continue;
        }
        const role = roleOf(listTextureSlots(t));
        const [w, h] = t.getSize() ?? [0, 0];
        const scale = Math.min(1, maxTexture / Math.max(w, h, 1));
        const tw = floorPow2(Math.round(w * scale));
        const th = floorPow2(Math.round(h * scale));
        let img = sharp(Buffer.from(t.getImage()), { limitInputPixels: false });
        if (tw !== w || th !== h) img = img.resize(tw, th, { kernel: "lanczos3", fit: "fill" });
        if (mode === "webp") {
          const out = await img.webp({ quality: role === "color" ? 88 : 92, lossless: role === "normal" }).toBuffer();
          t.setImage(new Uint8Array(out)).setMimeType("image/webp").setURI("");
        } else {
          const png = join(work, `${i}.png`);
          const ktx = join(work, `${i}.ktx2`);
          i++;
          await writeFile(png, await img.png({ compressionLevel: 1 }).toBuffer());
          await run(process.env.TOKTX || "toktx", [...toktxArgs(role, hero), ktx, png], { maxBuffer: 16 * 1024 * 1024 });
          t.setImage(new Uint8Array(await readFile(ktx))).setMimeType("image/ktx2").setURI("");
        }
      }
    } finally {
      await rm(work, { recursive: true, force: true });
    }
    if (mode === "ktx2") doc.createExtension(ALL_EXTENSIONS.find((E) => E.EXTENSION_NAME === "KHR_texture_basisu")).setRequired(true);
    if (mode === "webp") doc.createExtension(ALL_EXTENSIONS.find((E) => E.EXTENSION_NAME === "EXT_texture_webp")).setRequired(true);
  }

  // Hero models (faces, hands) keep 16-bit positions and normals: the default 14/10 bits shift shading on noses and brows.
  const q = hero ? { quantizePosition: 16, quantizeNormal: 16, quantizeTexcoord: 16 } : {};
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium", ...q }));
  await doc.transform(prune());

  const tmp = join(dirname(output), `.${basename(output, extname(output))}.${process.pid}.tmp.glb`);
  await (await io()).write(tmp, doc);
  await rename(tmp, output);
  const after = await inspect(output, opts.kind);
  return {
    output,
    textures: mode,
    notes,
    before: { fileMB: before.fileMB, triangles: before.triangles, textureGpuMB: before.textureGpuMB, materials: before.materials.length },
    after: { fileMB: after.fileMB, triangles: after.triangles, textureGpuMB: after.textureGpuMB, materials: after.materials.length },
    warnings: after.warnings,
  };
}
