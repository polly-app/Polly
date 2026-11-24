// Bakes the HQ interior's lightmaps: one atlas per bake type (lobby, office floors, Amenity floor,
// CEO office, Meeting floor) and theme (default, Halloween), with indirect light, soft contact
// shadows and the light of the designed fixtures (src/office/interior/bake/).
//
//   pnpm bake                      (from web/) bakes everything: about 30 minutes on an M5 GPU at the
//                                  default 512 samples (the first run on a machine also compiles
//                                  Cycles' Metal kernels, 10 to 20 minutes, cached afterwards)
//   pnpm bake --only office        one type (lobby | office | amenity | ceo | meeting)
//   pnpm bake --theme halloween    one theme
//   pnpm bake --samples 128        about 1 minute per atlas, a little noisier (default 512)
//   pnpm bake --cpu                bakes on the CPU (if the GPU device misbehaves)
//   pnpm bake --keep               keeps the work folder (glTF, raw bakes) and prints its path
//   pnpm bake --dry                only unwraps and prints the atlas stats (no Blender)
//
// Re-run it whenever the shell, the fixtures (bake/fixtures.ts), the lighting design
// (`BAKE_LIGHTS` in bake/bakeScene.ts) or the palette change. A stale bake is caught: the app
// recomputes the lightmap UVs and draws no lightmap whose `layoutKey` does not match (it logs a
// warning in development), and a unit test fails until the bake is redone.
//
// Steps: (1) Vite loads bake/bakeScene.ts in Node and builds each type's shell exactly as the app
// does, unwraps it into its atlas and writes it as glTF (lightmap UVs as the first UV set) with a
// JSON of its lights, surfaces and atlas size. (2) Blender (headless, Cycles on the GPU) imports
// it, sets the sky and the lights per theme and bakes diffuse light (direct + indirect, without the
// surface colour) into a float image (bake_lightmaps.py). (3) Here: each raw bake is lightly
// denoised (an edge-keeping 5 x 5 filter that stays inside its chart), scaled so its
// bright end fills the range, sRGB-encoded with a little dither and saved as lossless WebP in
// public/lightmaps/; src/office/interior/bake/manifest.json records the scale and the layout key.
//
// Needs Blender 4.2+ (`$BLENDER`, else /opt/homebrew/bin/blender, /Applications/Blender.app, or
// `blender` on PATH). Only writes inside public/lightmaps/, the manifest and a temp folder.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import sharp from "sharp";
import { createServer } from "vite";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(HERE, "../..");
const OUT_DIR = join(WEB, "public/lightmaps");
const MANIFEST = join(WEB, "src/office/interior/bake/manifest.json");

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

/** One glTF per type: every baked part as its own mesh, lightmap UVs as TEXCOORD_0. */
async function writeGltf(shell, file) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene("bake");
  for (const { id, geometry } of shell.parts) {
    const pos = geometry.getAttribute("position").array;
    const nor = geometry.getAttribute("normal").array;
    const uv1 = geometry.getAttribute("uv1").array;
    // glTF UVs have v down; Blender flips them back on import, so v stays "up" in the bake.
    const uv = new Float32Array(uv1.length);
    for (let i = 0; i < uv1.length; i += 2) {
      uv[i] = uv1[i];
      uv[i + 1] = 1 - uv1[i + 1];
    }
    const prim = doc
      .createPrimitive()
      .setAttribute("POSITION", doc.createAccessor().setType("VEC3").setArray(new Float32Array(pos)).setBuffer(buffer))
      .setAttribute("NORMAL", doc.createAccessor().setType("VEC3").setArray(new Float32Array(nor)).setBuffer(buffer))
      .setAttribute("TEXCOORD_0", doc.createAccessor().setType("VEC2").setArray(uv).setBuffer(buffer))
      .setMaterial(doc.createMaterial(id).setDoubleSided(true));
    scene.addChild(doc.createNode(id).setMesh(doc.createMesh(id).addPrimitive(prim)));
  }
  await new NodeIO().write(file, doc);
}

/** Linear to sRGB-encoded, 0 to 1. */
const encode = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

/**
 * Takes the edge off the path-tracing noise: a 5 x 5 bilateral filter (weights fall with distance
 * and with the difference in brightness, so shadow edges stay). Texels the bake left empty are
 * skipped, and the radius (2) never reaches across the 2 + 2 texel gap between two charts.
 */
function denoise(raw, width, height) {
  const out = new Float32Array(raw.length);
  const lum = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) lum[i] = 0.2126 * raw[i * 4] + 0.7152 * raw[i * 4 + 1] + 0.0722 * raw[i * 4 + 2];
  const R = 2;
  const sigmaS = 1.4;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const l0 = lum[i];
      if (l0 <= 0) continue;
      // Relative brightness tolerance: about the noise at this level.
      const sigmaR = 0.18 * l0 + 1e-4;
      let r = 0;
      let g = 0;
      let b = 0;
      let wsum = 0;
      for (let dy = -R; dy <= R; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          const j = yy * width + xx;
          const l = lum[j];
          if (l <= 0) continue;
          const d = (l - l0) / sigmaR;
          const w = Math.exp(-(dx * dx + dy * dy) / (2 * sigmaS * sigmaS) - 0.5 * d * d);
          r += raw[j * 4] * w;
          g += raw[j * 4 + 1] * w;
          b += raw[j * 4 + 2] * w;
          wsum += w;
        }
      }
      out[i * 4] = r / wsum;
      out[i * 4 + 1] = g / wsum;
      out[i * 4 + 2] = b / wsum;
      out[i * 4 + 3] = 1;
    }
  return out;
}

/** A raw float bake (RGBA, rows bottom-up) to an 8-bit sRGB RGB buffer (rows top-down) and its scale. */
function toLdr(input, width, height) {
  const raw = denoise(input, width, height);
  // Scale: the 99.7th percentile of luminance over lit texels maps to 0.92.
  const lum = [];
  for (let i = 0; i < width * height; i++) {
    const l = 0.2126 * raw[i * 4] + 0.7152 * raw[i * 4 + 1] + 0.0722 * raw[i * 4 + 2];
    if (l > 0) lum.push(l);
  }
  lum.sort((a, b) => a - b);
  const hi = lum.length ? lum[Math.floor(lum.length * 0.997)] : 1;
  const scale = hi / 0.92;
  const out = Buffer.alloc(width * height * 3);
  let seed = 12345;
  const rand = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let y = 0; y < height; y++) {
    const src = height - 1 - y;
    for (let x = 0; x < width; x++) {
      const i = (src * width + x) * 4;
      const o = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) {
        const v = encode(Math.min(Math.max(raw[i + c] / scale, 0), 1));
        out[o + c] = Math.min(255, Math.max(0, Math.floor(v * 255 + rand())));
      }
    }
  }
  return { rgb: out, scale };
}

async function main() {
  const only = arg("only", null);
  const onlyTheme = arg("theme", null);
  const samples = Number(arg("samples", 512));
  const device = flag("cpu") ? "CPU" : "GPU";
  const keep = flag("keep");
  const work = await mkdtemp(join(tmpdir(), "polly-bake-"));
  const vite = await createServer({ root: WEB, configFile: false, logLevel: "error", server: { middlewareMode: true, hmr: false }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const scene = await vite.ssrLoadModule("/src/office/interior/bake/bakeScene.ts");
    const types = scene.BAKE_TYPES.filter((t) => !only || t === only);
    const themes = scene.BAKE_THEMES.filter((t) => !onlyTheme || t === onlyTheme);
    if (types.length === 0 || themes.length === 0) throw new Error(`nothing to bake (--only ${only} --theme ${onlyTheme})`);
    const jobs = [];
    for (const type of types) {
      const shell = scene.bakedShell(type);
      const [width, height] = scene.ATLAS[type];
      const gltf = join(work, `${type}.glb`);
      await writeGltf(shell, gltf);
      const albedo = Object.fromEntries(themes.map((th) => [th, Object.fromEntries(shell.parts.map((p) => [p.id, scene.partAlbedo(type, p.id, th)]))]));
      const lights = Object.fromEntries(themes.map((th) => [th, scene.BAKE_LIGHTS[th]]));
      jobs.push({ type, gltf, width, height, emitters: shell.fixtures.emitters, albedo, lights, themes, layoutKey: shell.layoutKey, texel: shell.texel });
      console.log(`${type}: ${shell.parts.length} parts, ${shell.charts} charts, ${(shell.fill * 100).toFixed(0)}% filled, ${(shell.texel * 100).toFixed(2)} cm/texel, ${shell.fixtures.emitters.length} lights`);
    }
    if (flag("dry")) return;
    const jobFile = join(work, "jobs.json");
    await writeFile(jobFile, JSON.stringify({ samples, device, pad: 2, out: work, jobs }));

    const blender = findBlender();
    console.log(`baking with ${blender} (${samples} samples)...`);
    execFileSync(blender, ["--background", "--factory-startup", "--python", join(HERE, "bake_lightmaps.py"), "--", jobFile], { stdio: "inherit" });

    await mkdir(OUT_DIR, { recursive: true });
    const manifest = existsSync(MANIFEST) ? JSON.parse(await readFile(MANIFEST, "utf8")) : { version: 1, types: {} };
    for (const job of jobs) {
      const entry = { layoutKey: job.layoutKey, texel: job.texel, size: [job.width, job.height], themes: manifest.types[job.type]?.layoutKey === job.layoutKey ? (manifest.types[job.type].themes ?? {}) : {} };
      for (const theme of job.themes) {
        const raw = new Float32Array((await readFile(join(work, `${job.type}-${theme}.f32`))).buffer.slice(0));
        const { rgb, scale } = toLdr(raw, job.width, job.height);
        const file = `${job.type}-${theme}.webp`;
        await sharp(rgb, { raw: { width: job.width, height: job.height, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(join(OUT_DIR, file));
        entry.themes[theme] = { file, scale: Number(scale.toPrecision(5)) };
        console.log(`  ${file}: scale ${scale.toPrecision(4)}`);
      }
      manifest.types[job.type] = entry;
    }
    await writeFile(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`wrote ${MANIFEST}`);
  } finally {
    await vite.close();
    if (keep) console.log(`work folder kept: ${work}`);
    else await rm(work, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
