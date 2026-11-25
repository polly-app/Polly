// Interior texture pipeline: sources -> KTX2 (Basis Universal, via the `ktx2-encoder` WebAssembly
// build, so nothing outside npm is needed). Re-runnable: a map is re-encoded only when its source,
// its encoder settings or this pipeline changed.
//
//   pnpm textures            encode what changed (and generate missing derived sources)
//   pnpm textures --fetch    also download missing sources listed in manifest.mjs
//   pnpm textures --force    regenerate derived sources and re-encode everything
//   pnpm textures --only oak only entries whose name contains "oak"
//
// Writes `public/textures/interior/<name>_<map>.ktx2` and `src/office/interior/textureIndex.json`,
// which the app imports to know, without a request, which KTX2 files exist (with a content hash
// for cache busting) and each map's mean colour (the placeholder shown until the KTX2 arrives).
//
// Encoded with mipmaps and flipped vertically, so a KTX2 texture (never flipped on upload) maps
// exactly as its source image did through TextureLoader (flipped on upload).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeToKTX2 } from "ktx2-encoder";
import sharp from "sharp";
import { encoderOptions, mapHash, TEXTURE_DIR, TEXTURES } from "./manifest.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIR = join(WEB, TEXTURE_DIR);
const INDEX = join(WEB, "src/office/interior/textureIndex.json");
const CACHE = join(tmpdir(), "polly-texture-sources");

const args = process.argv.slice(2);
const FORCE = args.includes("--force");
const FETCH = args.includes("--fetch");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;

// ---------------------------------------------------------------------------------------------
// Fetching

const UA = { "User-Agent": "polly-texture-pipeline" };
const PH_MAP = { diff: "diff", nor: "nor_gl", rough: "rough" };

async function download(url, to) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  writeFileSync(to, Buffer.from(await res.arrayBuffer()));
}

/** The downloaded source image of one map (a JPG in the cache folder). */
async function fetched(entry, map) {
  const f = entry.fetch;
  mkdirSync(CACHE, { recursive: true });
  if (f.from === "polyhaven") {
    const out = join(CACHE, `${f.id}_${PH_MAP[map]}_1k.jpg`);
    if (!existsSync(out)) await download(`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${f.id}/${f.id}_${PH_MAP[map]}_1k.jpg`, out);
    return out;
  }
  if (f.from === "ambientcg") {
    const zip = join(CACHE, `${f.id}_1K-JPG.zip`);
    if (!existsSync(zip)) await download(`https://ambientcg.com/get?file=${f.id}_1K-JPG.zip`, zip);
    const member = `${f.id}_1K-JPG_${f.files[map]}.jpg`;
    const out = join(CACHE, member);
    if (!existsSync(out)) writeFileSync(out, execFileSync("unzip", ["-p", zip, member], { maxBuffer: 1 << 28 }));
    return out;
  }
  throw new Error(`unknown source ${f.from}`);
}

// ---------------------------------------------------------------------------------------------
// Deriving and generating sources

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** Grey, with a linear mean of 0.5: the weave or grain only, for a material tinted by the palette. */
async function neutral(input, size) {
  const { data, info } = await sharp(input).resize(size, size).greyscale().raw().toBuffer({ resolveWithObject: true });
  const lin = Float64Array.from(data, (v) => toLinear(v / 255));
  const mean = lin.reduce((a, b) => a + b, 0) / lin.length;
  const out = Buffer.alloc(lin.length);
  for (let i = 0; i < lin.length; i++) out[i] = Math.round(toSrgb(Math.min(1, (lin[i] * 0.5) / mean)) * 255);
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 1 } });
}

/**
 * A colour map graded to a finish: desaturated by `sat` (0 grey, 1 as scanned) about each texel's
 * luminance, then each channel scaled in linear light so the map's mean is `mean` (sRGB 0-255).
 * The grain, knots and plank-to-plank variation stay; only the overall tone and saturation move.
 */
async function graded(input, size, { mean, sat }) {
  const { data, info } = await sharp(input).resize(size, size).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  const lin = new Float64Array(n * 3);
  const sum = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const r = toLinear(data[i * 3] / 255);
    const g = toLinear(data[i * 3 + 1] / 255);
    const b = toLinear(data[i * 3 + 2] / 255);
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const c = [l + sat * (r - l), l + sat * (g - l), l + sat * (b - l)];
    for (let k = 0; k < 3; k++) {
      lin[i * 3 + k] = c[k];
      sum[k] += c[k];
    }
  }
  const gain = mean.map((m, k) => toLinear(m / 255) / (sum[k] / n));
  const out = Buffer.alloc(n * 3);
  for (let i = 0; i < n * 3; i++) out[i] = Math.round(toSrgb(Math.min(1, lin[i] * gain[i % 3])) * 255);
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } });
}

/** A small deterministic PRNG (mulberry32), so generated textures are the same on every run. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generated textures. Each returns map -> sharp image at the entry's size.
 *
 * "slats": a slatted acoustic wall panel. 16 vertical oak slats per 1024 px (one repeat is 0.704 m,
 * so a 44 mm pitch: 27.5 mm slats with 16.5 mm gaps) on black felt. Each slat takes its own strip
 * of the oak veneer (the grain runs vertically in the scan) and a small tone shift, with rounded
 * edges in the normal map and the felt darkened next to them.
 */
const generators = {
  async slats(entry) {
    const N = entry.size.diff;
    const pitch = N / 16;
    const slat = Math.round(pitch * 0.625);
    const bevel = 3;
    const veneer = await sharp(join(DIR, "oak_veneer_01_diff.jpg")).resize(N, N).removeAlpha().raw().toBuffer();
    const vRough = await sharp(join(DIR, "oak_veneer_01_rough.jpg")).resize(N, N).greyscale().raw().toBuffer();
    const rand = rng(44);
    const offset = Array.from({ length: 16 }, () => Math.floor(rand() * N));
    const tone = Array.from({ length: 16 }, () => 0.94 + rand() * 0.12);
    const felt = Array.from({ length: N * N }, () => rand());
    const diff = Buffer.alloc(N * N * 3);
    const nor = Buffer.alloc(N * N * 3);
    const rough = Buffer.alloc(N * N);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const k = Math.floor(x / pitch);
        const u = x - k * pitch; // 0..pitch across one slat and its gap
        const onSlat = u < slat;
        let r;
        let g;
        let b;
        let nx = 0;
        if (onSlat) {
          const sx = (offset[k] + Math.round(u)) % N;
          const j = (y * N + sx) * 3;
          r = veneer[j] * tone[k];
          g = veneer[j + 1] * tone[k];
          b = veneer[j + 2] * tone[k];
          // Rounded edges: the surface turns away over `bevel` px on each side.
          const e = Math.min(u, slat - 1 - u);
          if (e < bevel) {
            const t = 1 - e / bevel;
            nx = (u < slat / 2 ? -1 : 1) * 0.75 * t;
            const shade = 1 - 0.25 * t;
            r *= shade;
            g *= shade;
            b *= shade;
          }
          rough[i] = Math.round(Math.min(255, vRough[y * N + sx] * 0.9));
        } else {
          // Black felt, a little speckled, in the slats' shadow near their edges.
          const d = Math.min(u - slat, pitch - u);
          const ao = 0.55 + 0.45 * Math.min(1, d / 6);
          const v = (20 + felt[i] * 10) * ao;
          r = v;
          g = v;
          b = v * 1.02;
          rough[i] = 245;
        }
        diff[i * 3] = Math.min(255, Math.round(r));
        diff[i * 3 + 1] = Math.min(255, Math.round(g));
        diff[i * 3 + 2] = Math.min(255, Math.round(b));
        const len = Math.hypot(nx, 1);
        nor[i * 3] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
        nor[i * 3 + 1] = 128;
        nor[i * 3 + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      }
    const img = (buf, channels, size) => sharp(buf, { raw: { width: N, height: N, channels } }).resize(size, size);
    return { diff: img(diff, 3, N), nor: img(nor, 3, entry.size.nor), rough: img(rough, 1, entry.size.rough) };
  },
  /**
   * The Game Room's carpet: a deep slate cut pile, mottled and flecked, with a sparse confetti of
   * small shapes in the brand's colours (rings, dots, triangles, squiggles, bars), as in any
   * bowling alley or arcade, kept quiet. Seamless: a shape near an edge is drawn again across it.
   */
  async carpet(entry) {
    const N = entry.size.diff;
    const rand = rng(260);
    const colours = ["#3aa6bb", "#7d66cf", "#bd5288", "#c4a64e", "#7fae55"];
    const shapes = [];
    for (let i = 0; i < 80; i++) {
      const x = rand() * N;
      const y = rand() * N;
      const c = colours[Math.floor(rand() * colours.length)];
      const s = N * (0.009 + rand() * 0.009);
      const turn = rand() * 360;
      const kind = Math.floor(rand() * 5);
      const w = s * 0.32;
      const shape =
        kind === 0
          ? `<circle r="${s * 0.6}" fill="none" stroke="${c}" stroke-width="${w}"/>`
          : kind === 1
            ? `<circle r="${s * 0.38}" fill="${c}"/>`
            : kind === 2
              ? `<path d="M 0 ${-s * 0.7} L ${s * 0.62} ${s * 0.4} L ${-s * 0.62} ${s * 0.4} Z" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round"/>`
              : kind === 3
                ? `<path d="M ${-s} 0 q ${s * 0.5} ${-s * 0.6} ${s} 0 t ${s} 0" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`
                : `<rect x="${-s * 0.7}" y="${-w / 2}" width="${s * 1.4}" height="${w}" rx="${w / 2}" fill="${c}"/>`;
      for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) shapes.push(`<g transform="translate(${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}) rotate(${turn.toFixed(0)})">${shape}</g>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}"><rect width="${N}" height="${N}" fill="rgb(42,47,64)"/>${shapes.join("")}</svg>`;
    const flat = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer();
    // Mottling: a few soft blobs of lighter and darker pile, wrapped.
    const blobs = Array.from({ length: 40 }, () => [rand() * N, rand() * N, N * (0.04 + rand() * 0.08), (rand() - 0.5) * 0.12]);
    const diff = Buffer.alloc(N * N * 3);
    const nor = Buffer.alloc(N * N * 3);
    const rough = Buffer.alloc(N * N);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        let m = 1;
        for (const [bx, by, r, k] of blobs) {
          const dx = Math.min(Math.abs(x - bx), N - Math.abs(x - bx));
          const dy = Math.min(Math.abs(y - by), N - Math.abs(y - by));
          const d2 = (dx * dx + dy * dy) / (r * r);
          if (d2 < 4) m += k * Math.exp(-d2);
        }
        // The pile: every tuft a little lighter or darker, so the confetti reads woven in.
        const tuft = 0.84 + rand() * 0.3;
        for (let c = 0; c < 3; c++) diff[i * 3 + c] = Math.min(255, Math.round(flat[i * 3 + c] * m * tuft));
        const nx = (rand() - 0.5) * 0.5;
        const ny = (rand() - 0.5) * 0.5;
        const len = Math.hypot(nx, ny, 1);
        nor[i * 3] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
        nor[i * 3 + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
        nor[i * 3 + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
        rough[i] = 225 + Math.floor(rand() * 30);
      }
    const img = (buf, channels, size) => sharp(buf, { raw: { width: N, height: N, channels } }).resize(size, size);
    return { diff: img(diff, 3, N), nor: img(nor, 3, entry.size.nor), rough: img(rough, 1, entry.size.rough) };
  },
};

/** Writes a source image as WebP: lossless for generated normal maps, lossy (q95 normals, q92 others) otherwise. */
async function writeSource(image, map, path, generated = false) {
  const webp = map === "nor" ? (generated ? { lossless: true } : { quality: 95 }) : { quality: 92 };
  await image.webp(webp).toFile(path);
}

async function ensureSources(entry) {
  const missing = Object.entries(entry.maps).filter(([map, ext]) => !existsSync(join(DIR, `${entry.name}_${map}.${ext}`)));
  if (entry.generate && (missing.length || FORCE)) {
    const images = await generators[entry.generate](entry);
    for (const [map, ext] of Object.entries(entry.maps)) await writeSource(images[map], map, join(DIR, `${entry.name}_${map}.${ext}`), true);
    console.log(`generated ${entry.name}`);
    return;
  }
  if (!entry.fetch) {
    if (missing.length) throw new Error(`${entry.name}: missing source ${missing.map(([m]) => m).join(", ")}`);
    return;
  }
  const todo = FORCE && FETCH ? Object.entries(entry.maps) : missing;
  if (!todo.length) return;
  if (!FETCH) throw new Error(`${entry.name}: missing source ${todo.map(([m]) => m).join(", ")} (run with --fetch to download it)`);
  for (const [map, ext] of todo) {
    const input = await fetched(entry, map);
    const size = entry.size?.[map] ?? 1024;
    const derive = entry.derive?.[map];
    const image = derive === "neutral" ? await neutral(input, size) : derive?.grade ? await graded(input, size, derive.grade) : sharp(input).resize(size, size);
    await writeSource(image, map, join(DIR, `${entry.name}_${map}.${ext}`));
    console.log(`fetched ${entry.name}_${map}.${ext}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Encoding

async function imageDecoder(buffer) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
}

/** Mean sRGB colour of a source (0-255), for the placeholder shown while its KTX2 loads. */
async function meanColor(buffer) {
  const s = await sharp(buffer).removeAlpha().stats();
  const c = s.channels.map((ch) => Math.round(ch.mean));
  return c.length === 1 ? [c[0], c[0], c[0]] : c.slice(0, 3);
}

/** The encoder prints progress to stdout from inside WebAssembly; keep the run's output readable. */
async function quietly(fn) {
  const write = process.stdout.write.bind(process.stdout);
  const log = console.log;
  process.stdout.write = () => true;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    process.stdout.write = write;
    console.log = log;
  }
}

async function main() {
  const index = existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, "utf8")) : {};
  const next = {};
  let encoded = 0;
  const t0 = performance.now();
  for (const entry of TEXTURES) {
    const selected = !only || entry.name.includes(only);
    if (selected) await ensureSources(entry);
    for (const [map, ext] of Object.entries(entry.maps)) {
      const key = `${entry.name}_${map}`;
      const src = join(DIR, `${key}.${ext}`);
      const out = join(DIR, `${key}.ktx2`);
      const buffer = readFileSync(src);
      const options = encoderOptions(map);
      const hash = mapHash(buffer, map);
      const meta = await sharp(buffer).metadata();
      const prev = index[key];
      if (!selected || (!FORCE && prev?.hash === hash && existsSync(out))) {
        if (prev) next[key] = prev;
        continue;
      }
      const t = performance.now();
      const ktx2 = await quietly(() => encodeToKTX2(new Uint8Array(buffer), { ...options, imageDecoder }));
      writeFileSync(out, ktx2);
      next[key] = { hash, ext, size: meta.width, mean: await meanColor(buffer), bytes: ktx2.length };
      encoded++;
      console.log(`${key}.ktx2  ${meta.width}px  ${(ktx2.length / 1024).toFixed(0)} KB  ${((performance.now() - t) / 1000).toFixed(1)} s`);
    }
  }
  // KTX2 files no entry produces any more.
  for (const key of Object.keys(index)) if (!next[key] && existsSync(join(DIR, `${key}.ktx2`))) rmSync(join(DIR, `${key}.ktx2`));
  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(INDEX, `${JSON.stringify(sorted, null, 2)}\n`);
  const total = Object.values(sorted).reduce((n, e) => n + e.bytes, 0);
  console.log(`${encoded} encoded, ${Object.keys(sorted).length} in the index (${(total / 1048576).toFixed(1)} MB of KTX2) in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}

await main();
