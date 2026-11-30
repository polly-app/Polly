// Look and perf checks on a running three.js / React Three Fiber page that installed web3d-hook.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import sharp from "sharp";
import { FRAME_BUDGETS, judge } from "./budgets.mjs";
import { isSoftware, Page } from "./chrome.mjs";

const pages = new Map();
let nextId = 1;

export function outDir() {
  return resolve(process.env.W3D_OUT || join(process.env.W3D_DATA || process.cwd(), "runs"));
}

async function ensure(dir) {
  await mkdir(dir, { recursive: true });
  return dir;
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");

function pageOf(id) {
  const key = id ?? [...pages.keys()].at(-1);
  const entry = pages.get(key);
  if (!entry) throw new Error(id ? `No page ${id}. Open one with page_open.` : "No page open. Use page_open first.");
  return entry;
}

const HOOK_MISSING =
  "The page has no window.__web3d. Install web3d-hook.js in the app (dev only) and reload: see the look-and-perf-checks skill.";

export async function openPage({ url, width = 1280, height = 720, scale = 1, timeoutMs = 90_000 }) {
  const started = Date.now();
  const page = await Page.open(url, { width, height, scale, timeoutMs });
  const gpu = await page.gpu();
  const hooked = await page.waitFor("window.__web3d && window.__web3d.ready", timeoutMs);
  const id = `p${nextId++}`;
  pages.set(id, { page, url, gpu });
  return {
    id,
    url,
    gpu,
    software: isSoftware(gpu),
    hook: hooked,
    sandbox: page.sandbox,
    readyMs: Date.now() - started,
    console: page.console.slice(-10),
    ...(hooked ? {} : { warning: HOOK_MISSING }),
  };
}

export async function closePage(id) {
  const entry = pageOf(id);
  await entry.page.close();
  pages.delete(id ?? [...pages.keys()].find((k) => pages.get(k) === entry));
  return { closed: true };
}

async function hook(entry, expr, timeoutMs) {
  const has = await entry.page.eval("!!window.__web3d");
  if (!has) throw new Error(HOOK_MISSING);
  return entry.page.eval(expr, timeoutMs);
}

async function withView(entry, view, fn) {
  if (view) await hook(entry, `window.__web3d.view(${JSON.stringify(view)})`);
  else await hook(entry, "window.__web3d.settle()");
  try {
    return await fn();
  } finally {
    if (view) await hook(entry, "window.__web3d.release()");
  }
}

export async function screenshot({ page, view, name }) {
  const entry = pageOf(page);
  const png = await withView(entry, view, () => entry.page.screenshot());
  const path = join(await ensure(join(outDir(), "shots")), `${name || "shot"}-${stamp()}.png`);
  await writeFile(path, png);
  return { path, view: view ?? "as is" };
}

export async function contactSheet({ page, views, cols = 2, name }) {
  const entry = pageOf(page);
  const shots = [];
  for (const v of views) shots.push({ label: v.label ?? JSON.stringify(v.pos), png: await withView(entry, v, () => entry.page.screenshot()) });
  const meta = await sharp(shots[0].png).metadata();
  const tw = Math.round(meta.width / 2);
  const th = Math.round(meta.height / 2);
  const label = 26;
  const rows = Math.ceil(shots.length / cols);
  const tiles = await Promise.all(
    shots.map(async (s) => {
      const text = Buffer.from(`<svg width="${tw}" height="${label}"><rect width="100%" height="100%" fill="#ffffff"/><text x="8" y="18" font-family="Helvetica, Arial" font-size="13" fill="#17151f">${String(s.label).replace(/[<>&]/g, "")}</text></svg>`);
      const img = await sharp(s.png).resize(tw, th).png().toBuffer();
      return sharp({ create: { width: tw, height: th + label, channels: 3, background: "#ffffff" } }).composite([{ input: text, top: 0, left: 0 }, { input: img, top: label, left: 0 }]).png().toBuffer();
    }),
  );
  const path = join(await ensure(join(outDir(), "shots")), `${name || "sheet"}-${stamp()}.png`);
  await sharp({ create: { width: tw * cols, height: (th + label) * rows, channels: 3, background: "#ffffff" } })
    .composite(tiles.map((t, i) => ({ input: t, top: Math.floor(i / cols) * (th + label), left: (i % cols) * tw })))
    .png()
    .toFile(path);
  return { path, views: views.length };
}

export async function perf({ page, seconds = 5, warmupMs = 2000, view, target = "laptop", name }) {
  const entry = pageOf(page);
  const budget = FRAME_BUDGETS[target];
  if (!budget) throw new Error(`Unknown target ${target}. Use one of ${Object.keys(FRAME_BUDGETS).join(", ")}.`);
  const sample = await withView(entry, view, async () => {
    await new Promise((r) => setTimeout(r, warmupMs));
    return hook(entry, `window.__web3d.sample(${Number(seconds)})`, (seconds + 30) * 1000);
  });
  const verdict = judge(sample, budget);
  const report = {
    name: name || "perf",
    when: new Date().toISOString(),
    url: entry.url,
    gpu: entry.gpu,
    view: view ?? "as is",
    target,
    sample,
    budgets: verdict.rows,
    allWithin: verdict.allWithin,
    note: isSoftware(entry.gpu)
      ? "SwiftShader (software WebGL): these timings mean nothing. Counts (calls, triangles, programs) are still right."
      : "Headless Chrome on this machine's GPU. Timings are a guide, not real-display numbers; counts are exact.",
  };
  const path = join(await ensure(join(outDir(), "perf")), `${report.name}-${stamp()}.json`);
  await writeFile(path, JSON.stringify(report, null, 2));
  return { path, ...report };
}

export async function perfTop({ page, seconds = 2, by = "object", n = 20, view }) {
  const entry = pageOf(page);
  const res = await withView(entry, view, () => hook(entry, `window.__web3d.top(${Number(seconds)}, 2000)`, (seconds + 30) * 1000));
  const keyOf = { object: (o) => o.path, name: (o) => o.name, parent: (o) => o.parent || "(none)", material: (o) => o.material || "(none)", geometry: (o) => o.geometry || "(none)" }[by];
  if (!keyOf) throw new Error("by must be object, name, parent, material or geometry");
  const groups = new Map();
  for (const o of res.objects) {
    const k = keyOf(o);
    const g = groups.get(k) ?? { key: k, objects: 0, calls: 0, shadowCalls: 0, triangles: 0, shadowTriangles: 0, example: o };
    g.objects++;
    g.calls += o.calls;
    g.shadowCalls += o.shadowCalls;
    g.triangles += o.triangles;
    g.shadowTriangles += o.shadowTriangles;
    groups.set(k, g);
  }
  const all = [...groups.values()].map((g) => ({ ...g, calls: Math.round(g.calls * 10) / 10, example: { name: g.example.name, path: g.example.path, material: g.example.material, pos: g.example.pos } }));
  return {
    frames: res.frames,
    perFrame: res.perFrame,
    by,
    byCalls: [...all].sort((a, b) => b.calls - a.calls).slice(0, n),
    byTriangles: [...all].sort((a, b) => b.triangles - a.triangles).slice(0, n),
    hint: by === "geometry" ? "Many objects sharing one geometry with many calls: instance them (InstancedMesh) or merge." : undefined,
  };
}

export async function perfCompare({ a, b }) {
  const load = async (p) => JSON.parse(await readFile(p, "utf8"));
  const [ra, rb] = await Promise.all([load(a), load(b)]);
  const rows = Object.keys(ra.sample)
    .filter((k) => typeof ra.sample[k] === "number" && typeof rb.sample[k] === "number")
    .map((k) => {
      const va = ra.sample[k];
      const vb = rb.sample[k];
      return { metric: k, a: va, b: vb, change: Math.round((vb - va) * 100) / 100, percent: va ? Math.round(((vb - va) / va) * 1000) / 10 : null };
    });
  return { a: { name: ra.name, when: ra.when }, b: { name: rb.name, when: rb.when }, rows };
}

/** Saves a screenshot from a fixed view as a baseline PNG plus its view. */
export async function baselineSave({ page, view, path }) {
  const shot = await screenshot({ page, view, name: "baseline" });
  const out = resolve(path);
  await ensure(dirname(out));
  await writeFile(out, await readFile(shot.path));
  await writeFile(out.replace(/\.png$/i, "") + ".json", JSON.stringify({ view: view ?? null }, null, 2));
  return { path: out, view: view ?? null };
}

/** Shoots the baseline's view again and compares pixel by pixel. */
export async function screenshotDiff({ page, path, threshold = 0.5, tolerance = 12 }) {
  const base = resolve(path);
  const meta = JSON.parse(await readFile(base.replace(/\.png$/i, "") + ".json", "utf8").catch(() => '{"view":null}'));
  const shot = await screenshot({ page, view: meta.view ?? undefined, name: "diff-now" });
  const a = await sharp(base).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const b = await sharp(shot.path).removeAlpha().resize(a.info.width, a.info.height).raw().toBuffer({ resolveWithObject: true });
  const { width, height } = a.info;
  const mask = Buffer.alloc(width * height * 3);
  let changed = 0;
  let box = null;
  for (let i = 0, p = 0; p < width * height; p++, i += 3) {
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    const grey = Math.round((a.data[i] + a.data[i + 1] + a.data[i + 2]) / 6) + 100;
    if (d > tolerance) {
      changed++;
      mask[i] = 230;
      mask[i + 1] = 30;
      mask[i + 2] = 30;
      const x = p % width;
      const y = Math.floor(p / width);
      box = box ? { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) } : { x0: x, y0: y, x1: x, y1: y };
    } else mask[i] = mask[i + 1] = mask[i + 2] = grey;
  }
  const diffPath = shot.path.replace(/\.png$/, "-diff.png");
  await sharp(mask, { raw: { width, height, channels: 3 } }).png().toFile(diffPath);
  const percent = Math.round((changed / (width * height)) * 10000) / 100;
  return { baseline: base, now: shot.path, diff: diffPath, changedPercent: percent, box, pass: percent <= threshold, threshold };
}

export async function findObjects({ page, name, limit = 30 }) {
  return hook(pageOf(page), `window.__web3d.find(${JSON.stringify(name)}, ${Number(limit)})`);
}

export async function pageInfo({ page }) {
  const entry = pageOf(page);
  return { url: entry.url, ...(await hook(entry, "window.__web3d.info()")), console: entry.page.console.slice(-10) };
}

export async function closeAll() {
  for (const { page } of pages.values()) await page.close().catch(() => {});
  pages.clear();
}
