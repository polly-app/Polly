// Bakes ambient occlusion for the interior's furniture and decor models, once per model: it does
// not depend on where a piece stands, so every placement on every floor shares it.
//
//   pnpm bake:ao                   (from web/) bakes every model in MODEL_SPECS and DECOR_SPECS
//   pnpm bake:ao --only sofa       models whose file name contains "sofa" (a,b for several)
//   pnpm bake:ao --samples 128     faster, noisier (default 384)
//   pnpm bake:ao --cpu             bakes on the CPU (if the GPU device misbehaves)
//   pnpm bake:ao --keep            keeps the work folder and prints its path
//   pnpm bake:ao --dry             only measures and prints what it would bake (no Blender)
//
// Two results per model:
//   1. An occlusion map in the model's own GLB (public/models/interior/<file>.glb): a second UV
//      set (TEXCOORD_1, an automatic unwrap) and an `occlusionTexture` on every material of the
//      file that reads it. Inner corners, the underside of seats, the gaps between slats and
//      drawers darken softly. Three.js applies it to the indirect light (ambient, sky, room
//      reflections), as glTF intends; modelKit.ts shares one texture per model across all
//      instances. `pnpm assets` carries both through to models-opt/.
//   2. For furniture that stands on the floor: a contact-shadow stamp, the occlusion the piece
//      casts on the floor under it (its legs, base and seat), in the placement's frame.
//      src/office/interior/furnitureStamps.json; FloorShade.tsx draws one per placement.
//
// The bake sees each model as it is drawn: Vite loads modelKit.ts in Node and the vertices go
// through its `fitMatrix` (turn, footprint scale, standing on y = 0), so occlusion distances are in
// metres. Furniture and the props that stand on something get a floor under them during the bake
// (so the feet and the base darken where they meet it); hanging and wall pieces do not.
//
// Re-runnable: an existing bake is stripped from each file first, so baking twice gives the same
// geometry. Re-run it after replacing a model or changing its spec (yaw, fit, size) in modelKit.ts.
//
// Steps: (1) here: read each GLB, put its triangles in the placement frame, weld them by position
// (so the unwrap finds connected charts) and write them for Blender; (2) Blender (headless, Cycles
// on the GPU, ao_bake.py) builds each mesh in that exact face order, unwraps it (Smart UV
// Project), bakes AO into the map and, for floor pieces, onto a plane under them; (3) here: blur
// the raw bakes a little, write the UVs into the GLB (unweld, set, weld), embed the map as WebP
// and write the stamps.
//
// Needs Blender 4.2+ (`$BLENDER`, else /opt/homebrew/bin/blender, /Applications/Blender.app, or
// `blender` on PATH). Writes only the model files it bakes, the stamps JSON and a temp folder.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTTextureWebP } from "@gltf-transform/extensions";
import { prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { createServer } from "vite";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(HERE, "../..");
const MODELS = join(WEB, "public/models/interior");
const STAMPS = join(WEB, "src/office/interior/furnitureStamps.json");

/** Occlusion distance on the model (metres): how far a surface looks for something covering it. */
const AO_DISTANCE = 0.35;
/**
 * Occlusion distance for the floor stamp: far enough that a table top 0.75 m up shades the floor
 * under it (softly, as in a lit room), not only the feet.
 */
const STAMP_DISTANCE = 1.0;
/** How far a stamp reaches past the piece; its outer part fades to nothing. */
const STAMP_MARGIN = 0.6;
/** Floor stamp resolution (metres per texel); FloorShade's canvas is about 3.3 cm per pixel. */
const STAMP_TEXEL = 0.04;
/** Pieces that hang or sit on a wall: no floor under them in the bake. */
const NO_GROUND = new Set(["pendant", "art_1", "art_2", "clock"]);
/** Furniture that gets no floor stamp: on top of other pieces, or kept with its kit piece. */
const NO_STAMP = new Set(["monitor", "planter"]);
/** A model raised this high (spec.y, metres) hangs from the ceiling: nothing standing on furniture is. */
const HUNG_Y = 2;
/** Kit pieces that get no floor stamp: rugs lie flat, the bar's bottles stand on the back bar's shelves. */
const NO_KIT_STAMP = new Set(["rug", "rugAlt", "rugLarge", "barBottles"]);

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : (process.argv[i + 1] ?? fallback);
}
const flag = (name) => process.argv.includes(`--${name}`);

function findBlender() {
  const candidates = [process.env.BLENDER, "/opt/homebrew/bin/blender", "/Applications/Blender.app/Contents/MacOS/Blender"].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  return "blender";
}

/** Map size by the model's surface area (m²): small props get 256, big pieces 512. */
function mapSize(area) {
  if (area > 4) return 512;
  return 256;
}

async function newIO() {
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
}

/** Removes an earlier bake: the second UV set, the occlusion maps. */
function stripBake(doc) {
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const uv1 = prim.getAttribute("TEXCOORD_1");
      if (uv1) prim.setAttribute("TEXCOORD_1", null);
    }
  for (const mat of doc.getRoot().listMaterials()) mat.setOcclusionTexture(null);
}

/** Gives every node its own mesh, so each copy of a shared mesh gets its own occlusion. */
function unshareMeshes(doc) {
  const seen = new Set();
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    if (seen.has(mesh)) node.setMesh(mesh.clone());
    else seen.add(mesh);
  }
}

const opaque = (prim) => (prim.getMaterial()?.getAlphaMode() ?? "OPAQUE") === "OPAQUE";

/** Every triangle of the file in the placement frame, welded by position, with its primitive. */
function collect(doc, THREE, fit, key, spec) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const all = []; // { prim, world: Matrix4 }
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const world = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    for (const prim of mesh.listPrimitives()) all.push({ prim, world });
  });
  // Cut-out and see-through surfaces (leaf cards, a mesh chair back) neither take nor cast
  // occlusion: as solid quads they would darken everything round them.
  const items = all.filter(({ prim }) => prim.getMode() === 4 && opaque(prim));
  // Bounds after the turn, as prepareModel measures them.
  const turn = new THREE.Matrix4().makeRotationY(spec.yaw ?? 0);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const el = [0, 0, 0];
  for (const { prim, world } of all) {
    const pos = prim.getAttribute("POSITION");
    const m = new THREE.Matrix4().multiplyMatrices(turn, world);
    for (let i = 0; i < pos.getCount(); i++) box.expandByPoint(v.fromArray(pos.getElement(i, el)).applyMatrix4(m));
  }
  const normalise = fit(key, spec, box);
  const welder = new Welder(THREE);
  for (const { prim, world } of items) {
    const m = new THREE.Matrix4().multiplyMatrices(normalise, world);
    const pos = prim.getAttribute("POSITION");
    const idx = prim.getIndices();
    welder.add(
      prim,
      pos.getCount(),
      (i, out) => out.fromArray(pos.getElement(i, el)).applyMatrix4(m),
      idx ? idx.getCount() : pos.getCount(),
      (k) => (idx ? idx.getScalar(k) : k),
    );
  }
  return welder.result();
}

/** The triangles of a code-built kit piece (furnitureKit.ts): already in the placement frame. */
function kitTriangles(geometry, THREE) {
  const pos = geometry.getAttribute("position");
  const idx = geometry.getIndex();
  const welder = new Welder(THREE);
  welder.add(null, pos.count, (i, out) => out.fromBufferAttribute(pos, i), idx ? idx.count : pos.count, (k) => (idx ? idx.getX(k) : k));
  return welder.result();
}

/** Collects triangles, welding their corners by position (0.1 mm) so the unwrap finds charts. */
class Welder {
  constructor(THREE) {
    this.THREE = THREE;
    this.verts = [];
    this.index = new Map();
    this.faces = [];
    this.ranges = [];
    this.area = 0;
  }

  /** `vertex(i, out)` writes vertex i in metres; `corner(k)` is the vertex of corner k. */
  add(tag, vertexCount, vertex, cornerCount, corner) {
    const { verts, index, faces } = this;
    const v = new this.THREE.Vector3();
    const a = new this.THREE.Vector3();
    const b = new this.THREE.Vector3();
    const c = new this.THREE.Vector3();
    const local = new Array(vertexCount);
    const welded = (i) => {
      if (local[i] !== undefined) return local[i];
      vertex(i, v);
      const key = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
      let w = index.get(key);
      if (w === undefined) {
        w = verts.length / 3;
        verts.push(v.x, v.y, v.z);
        index.set(key, w);
      }
      local[i] = w;
      return w;
    };
    const start = faces.length / 3;
    for (let t = 0; t + 2 < cornerCount; t += 3) {
      let f = [welded(corner(t)), welded(corner(t + 1)), welded(corner(t + 2))];
      if (f[0] === f[1] || f[1] === f[2] || f[0] === f[2]) {
        // A sliver that welds to a line: its own three vertices, so Blender gets a valid face.
        f = f.map((w) => {
          verts.push(verts[w * 3], verts[w * 3 + 1], verts[w * 3 + 2]);
          return verts.length / 3 - 1;
        });
      }
      faces.push(...f);
      a.fromArray(verts, f[0] * 3);
      b.fromArray(verts, f[1] * 3);
      c.fromArray(verts, f[2] * 3);
      this.area += b.sub(a).cross(c.sub(a)).length() / 2;
    }
    this.ranges.push({ prim: tag, start, count: cornerCount / 3 });
  }

  result() {
    const bounds = new this.THREE.Box3();
    const v = new this.THREE.Vector3();
    for (let i = 0; i < this.verts.length; i += 3) bounds.expandByPoint(v.fromArray(this.verts, i));
    return { verts: this.verts, faces: this.faces, ranges: this.ranges, area: this.area, bounds };
  }
}

/** A box blur of radius 1 that ignores texels the bake left empty (alpha 0). */
function soften(raw, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const i = (yy * w + xx) * 4;
          if (raw[i + 3] <= 0) continue;
          sum += raw[i];
          n += 1;
        }
      out[y * w + x] = n ? sum / n : 1;
    }
  return out;
}

/** Rows bottom-up (Blender) to top-down 8-bit grey. */
function toGrey(values, w, h, map = (x) => x) {
  const out = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) out[(h - 1 - y) * w + x] = Math.max(0, Math.min(255, Math.round(map(values[y * w + x]) * 255)));
  return out;
}

/** Sets TEXCOORD_1 on a primitive from per-corner UVs: unwelds it, then the caller welds the file. */
function setCornerUVs(doc, prim, uvs) {
  const idx = prim.getIndices();
  const count = idx ? idx.getCount() : prim.getAttribute("POSITION").getCount();
  const buffer = doc.getRoot().listBuffers()[0];
  if (idx) {
    for (const semantic of prim.listSemantics()) {
      const src = prim.getAttribute(semantic);
      const size = src.getElementSize();
      const Array_ = src.getArray().constructor;
      const out = new Array_(count * size);
      const raw = src.getArray();
      for (let k = 0; k < count; k++) {
        const i = idx.getScalar(k);
        for (let j = 0; j < size; j++) out[k * size + j] = raw[i * size + j];
      }
      const acc = doc.createAccessor().setType(src.getType()).setArray(out).setNormalized(src.getNormalized()).setBuffer(buffer);
      prim.setAttribute(semantic, acc);
    }
    prim.setIndices(null);
  }
  const uv = new Uint16Array(count * 2);
  // Blender's v runs up from the bottom of the image, glTF's down from the top.
  const q = (x) => Math.round(Math.max(0, Math.min(1, x)) * 65535);
  for (let k = 0; k < count; k++) {
    uv[k * 2] = q(uvs[k * 2]);
    uv[k * 2 + 1] = q(1 - uvs[k * 2 + 1]);
  }
  prim.setAttribute("TEXCOORD_1", doc.createAccessor().setType("VEC2").setArray(uv).setNormalized(true).setBuffer(buffer));
}

/** The floor rectangle a stamp covers: the piece's bounds and a margin for the shadow's fade. */
function stampOf(b) {
  const m = STAMP_MARGIN;
  const rect = [b.min.x - m, b.min.z - m, b.max.x + m, b.max.z + m];
  const w = Math.min(128, Math.ceil((rect[2] - rect[0]) / STAMP_TEXEL));
  const h = Math.min(128, Math.ceil((rect[3] - rect[1]) / STAMP_TEXEL));
  return { rect, w, h, distance: STAMP_DISTANCE };
}

/**
 * A baked stamp as stored in furnitureStamps.json: how much each texel of the floor is shaded
 * (1 - occlusion, 0-255), row 0 at the -z edge (the plane's v runs along +z, see ao_bake.py, and
 * Blender's rows go bottom-up).
 */
async function readStamp(work, job) {
  const s = job.stamp;
  const raw = new Float32Array((await readFile(join(work, `${job.name}.stamp.f32`))).buffer.slice(0));
  // Occlusion, softened (two passes of a 3 x 3 box: the bake is a little noisy), faded to zero
  // over the outer part of the margin so no stamp shows its edge.
  let occ = new Float32Array(s.w * s.h);
  for (let i = 0; i < occ.length; i++) occ[i] = 1 - Math.max(0, Math.min(1, raw[i * 4]));
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(occ.length);
    for (let y = 0; y < s.h; y++)
      for (let x = 0; x < s.w; x++) {
        let sum = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= s.w || yy >= s.h) continue;
            sum += occ[yy * s.w + xx];
            n += 1;
          }
        next[y * s.w + x] = sum / n;
      }
    occ = next;
  }
  const fade = (STAMP_MARGIN * 0.5) / STAMP_TEXEL; // texels
  const shade = Buffer.alloc(s.w * s.h);
  for (let y = 0; y < s.h; y++)
    for (let x = 0; x < s.w; x++) {
      const edge = Math.min(x + 0.5, y + 0.5, s.w - x - 0.5, s.h - y - 0.5);
      const t = Math.min(1, edge / fade);
      shade[y * s.w + x] = Math.round(occ[y * s.w + x] * t * t * (3 - 2 * t) * 255);
    }
  return { rect: s.rect.map((v) => Number(v.toFixed(3))), size: [s.w, s.h], shade: shade.toString("base64") };
}

async function main() {
  const only = arg("only", null);
  // `--only a,b`: every file or kit piece whose name contains one of them.
  const picked = (name) => !only || only.split(",").some((o) => name.includes(o));
  const samples = Number(arg("samples", 384));
  const device = flag("cpu") ? "CPU" : "GPU";
  const keep = flag("keep");
  const io = await newIO();
  const work = await mkdtemp(join(tmpdir(), "polly-ao-"));
  const vite = await createServer({ root: WEB, configFile: false, logLevel: "error", server: { middlewareMode: true, hmr: false }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const kit = await vite.ssrLoadModule("/src/office/interior/modelKit.ts");
    const THREE = await vite.ssrLoadModule("three");
    const entries = [];
    const files = new Set();
    for (const [key, spec] of Object.entries(kit.MODEL_SPECS)) {
      if (!spec || files.has(spec.file)) continue;
      files.add(spec.file);
      // A piece hung on a wall or from the ceiling has no floor under it; one standing on another
      // piece (spec.y above the floor) has its host's top under it, and casts no floor stamp.
      const hung = spec.mount === "wall" || (spec.y ?? 0) >= HUNG_Y;
      const raised = (spec.y ?? 0) > 0;
      entries.push({ key, spec, furniture: true, ground: !hung, stamp: !raised && !hung && !NO_STAMP.has(key) && !spec.copies && !spec.keepKit });
    }
    for (const [name, spec] of Object.entries(kit.DECOR_SPECS)) {
      if (files.has(spec.file)) continue;
      files.add(spec.file);
      entries.push({ key: `decor:${name}`, spec, furniture: false, ground: !NO_GROUND.has(name), stamp: false });
    }
    const chosen = entries.filter((e) => picked(e.spec.file));
    // Kit pieces (furnitureKit.ts) that stand on the floor: a stamp only, from their geometry.
    const furnitureKit = await vite.ssrLoadModule("/src/office/interior/furnitureKit.ts");
    const kitPieces = furnitureKit.FURNITURE_TYPES.filter(
      (t) => (!kit.MODEL_SPECS[t] || kit.MODEL_SPECS[t].keepKit) && !NO_KIT_STAMP.has(t) && picked(`kit:${t}`),
    );
    if (chosen.length === 0 && kitPieces.length === 0) throw new Error(`nothing matches --only ${only}`);

    const jobs = [];
    const docs = new Map();
    const kitJobs = new Map();
    for (const e of chosen) {
      const doc = await io.read(join(MODELS, `${e.spec.file}.glb`));
      stripBake(doc);
      unshareMeshes(doc);
      const geo = collect(doc, THREE, kit.fitMatrix, e.key, e.spec);
      const name = e.spec.file;
      if (geo.faces.length === 0) {
        // Only cut-out surfaces (a plant of leaf cards): nothing to bake; keep the file as it was.
        console.log(`${name.padEnd(20)} no opaque surface, skipped`);
        continue;
      }
      const size = mapSize(geo.area);
      const b = geo.bounds;
      const job = {
        name,
        verts: join(work, `${name}.verts.f32`),
        faces: join(work, `${name}.faces.u32`),
        size,
        distance: AO_DISTANCE,
        ground: e.ground ? (e.spec.y ?? 0) : null,
        bounds: [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z],
      };
      if (e.stamp) job.stamp = stampOf(b);
      await writeFile(job.verts, Buffer.from(new Float32Array(geo.verts).buffer));
      await writeFile(job.faces, Buffer.from(new Uint32Array(geo.faces).buffer));
      jobs.push(job);
      docs.set(name, { doc, ranges: geo.ranges, entry: e });
      console.log(
        `${name.padEnd(20)} ${String(geo.faces.length / 3).padStart(6)} tris  ${geo.area.toFixed(1).padStart(5)} m²  map ${size}` +
          (job.stamp ? `  stamp ${job.stamp.w}x${job.stamp.h}` : "") +
          (job.ground === null ? "  (no floor)" : ""),
      );
    }
    for (const type of kitPieces) {
      const geo = kitTriangles(furnitureKit.kitFor("default").geometries[type], THREE);
      const b = geo.bounds;
      const name = `kit-${type}`;
      const job = {
        name,
        verts: join(work, `${name}.verts.f32`),
        faces: join(work, `${name}.faces.u32`),
        size: null,
        ground: 0,
        bounds: [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z],
        stamp: stampOf(b),
      };
      await writeFile(job.verts, Buffer.from(new Float32Array(geo.verts).buffer));
      await writeFile(job.faces, Buffer.from(new Uint32Array(geo.faces).buffer));
      jobs.push(job);
      kitJobs.set(name, type);
      console.log(`${name.padEnd(20)} ${String(geo.faces.length / 3).padStart(6)} tris  stamp ${job.stamp.w}x${job.stamp.h}`);
    }
    if (flag("dry")) return;
    const jobFile = join(work, "jobs.json");
    await writeFile(jobFile, JSON.stringify({ samples, device, out: work, jobs }));
    const blender = findBlender();
    console.log(`baking with ${blender} (${samples} samples)...`);
    execFileSync(blender, ["--background", "--factory-startup", "--python", join(HERE, "ao_bake.py"), "--", jobFile], { stdio: "inherit" });

    const stamps = existsSync(STAMPS) ? JSON.parse(await readFile(STAMPS, "utf8")) : { version: 1, types: {} };
    for (const job of jobs) {
      if (kitJobs.has(job.name)) {
        stamps.types[kitJobs.get(job.name)] = await readStamp(work, job);
        continue;
      }
      const { doc, ranges, entry } = docs.get(job.name);
      // The map.
      const raw = new Float32Array((await readFile(join(work, `${job.name}.ao.f32`))).buffer.slice(0));
      // The brighter of the two sides (see ao_bake.py): the one that faces open space.
      const back = new Float32Array((await readFile(join(work, `${job.name}.ao-back.f32`))).buffer.slice(0));
      for (let i = 0; i < raw.length; i += 4) raw[i] = Math.max(raw[i], back[i]);
      const ao = toGrey(soften(raw, job.size, job.size), job.size, job.size);
      const webp = await sharp(ao, { raw: { width: job.size, height: job.size, channels: 1 } }).webp({ quality: 90, effort: 6 }).toBuffer();
      // The UVs, per corner in face order.
      const uvs = new Float32Array((await readFile(join(work, `${job.name}.uv.f32`))).buffer.slice(0));
      for (const r of ranges) setCornerUVs(doc, r.prim, uvs.subarray(r.start * 6, (r.start + r.count) * 6));
      if (!doc.getRoot().listExtensionsUsed().some((x) => x.extensionName === EXTTextureWebP.EXTENSION_NAME)) doc.createExtension(EXTTextureWebP).setRequired(true);
      const texture = doc.createTexture(`${job.name}_ao`).setImage(new Uint8Array(webp)).setMimeType("image/webp").setURI(`${job.name}_ao.webp`);
      for (const mat of doc.getRoot().listMaterials()) {
        if (mat.getAlphaMode() !== "OPAQUE") continue;
        mat.setOcclusionTexture(texture).setOcclusionStrength(1);
        mat.getOcclusionTextureInfo().setTexCoord(1);
      }
      await doc.transform(weld(), prune({ keepAttributes: true }));
      const out = join(MODELS, `${job.name}.glb`);
      const tmp = `${out}.tmp`;
      await writeFile(tmp, await io.writeBinary(doc));
      await rename(tmp, out);
      console.log(`  ${job.name}.glb: ${(webp.length / 1024).toFixed(1)} kB map`);
      if (job.stamp) stamps.types[entry.key] = await readStamp(work, job);
      else delete stamps.types[entry.key];
    }
    stamps.version = 1;
    stamps.note = "Generated by scripts/ao/bake-ao.mjs (pnpm bake:ao): contact-shadow stamps per furniture type, in the placement frame.";
    await writeFile(STAMPS, `${JSON.stringify(stamps)}\n`);
    console.log(`wrote ${STAMPS}`);
  } finally {
    await vite.close();
    if (keep) console.log(`work folder kept: ${work}`);
    else await rm(work, { recursive: true, force: true });
  }
}

await main();
