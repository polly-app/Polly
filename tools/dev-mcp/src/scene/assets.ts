// asset_check: the source models in web/public/models/ against the asset pipeline
// (web/scripts/assets/: manifest.json lists what `pnpm assets` converts; models-opt/index.json
// lists what it wrote). At run time characters/loaders.ts loads the models-opt copy of a file
// when index.json lists it, else the source, so the copy that counts for the budgets is that one.
// Node only: no page, no stack.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { type GlbInfo, readGlb } from "./glb.ts";

export const FIX_ASSETS = "run `pnpm assets` in web/";
export const FIX_MANIFEST = "add it to web/scripts/assets/manifest.json, then run `pnpm assets` in web/";

/** maxPrimitives: each primitive is a draw call per copy drawn (and per shadow pass). */
export type Thresholds = { maxTriangles: number; maxTexture: number; maxFileMB: number; maxPrimitives: number };
export const DEFAULT_THRESHOLDS: Thresholds = { maxTriangles: 50_000, maxTexture: 2048, maxFileMB: 25, maxPrimitives: 48 };

export type ModelReport = {
  file: string;
  inManifest: boolean;
  kind?: string;
  /** What the app loads: the optimized copy when index.json lists it, else the source. */
  loads: "opt" | "source";
  opt: "fresh" | "stale" | "missing" | "not listed" | "listed, file missing";
  sizeMB: number;
  optSizeMB?: number;
  triangles: number | null;
  uniqueTriangles?: number | null;
  optTriangles?: number | null;
  meshes?: number;
  primitives?: number;
  materials?: number;
  textures?: number;
  largestTexture?: string | null;
  optLargestTexture?: string | null;
  flags: string[];
  fix?: string;
  error?: string;
};

export type AssetReport = {
  models: number;
  checked: number;
  notInManifest: number;
  stale: number;
  notOptimized: number;
  overBudget: number;
  indexMissing: boolean;
  manifestOnly: string[];
  orphanOpt: string[];
  thresholds: Thresholds;
  results: ModelReport[];
};

/** `only` as a test: a glob with * and ? (matched against the whole path), else a substring. Any case. */
export function onlyMatcher(only?: string): (file: string) => boolean {
  if (!only) return () => true;
  if (/[*?]/.test(only)) {
    const re = new RegExp(`^${only.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, ".*")}$`, "i");
    return (f) => re.test(f) || re.test(f.split("/").pop() ?? f);
  }
  const lower = only.toLowerCase();
  return (f) => f.toLowerCase().includes(lower);
}

/** Every `.glb` under `dir`, as forward-slash paths relative to it, sorted. */
export function listGlbs(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.toLowerCase().endsWith(".glb")) out.push(relative(dir, p).split(sep).join("/"));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

const mb = (n: number) => Math.round((n / 1048576) * 10) / 10;
const texText = (t: GlbInfo["largestTexture"]) => (t ? `${t.width}x${t.height} ${t.format}` : null);

/** The flags of one model against the thresholds, on what the app loads. Pure. */
export function flagsOf(r: Pick<ModelReport, "inManifest" | "opt" | "loads">, loaded: { triangles: number | null; texture: { width: number; height: number } | null; bytes: number; primitives?: number }, t: Thresholds): string[] {
  const flags: string[] = [];
  if (!r.inManifest) flags.push("not in manifest (pnpm assets skips it)");
  else if (r.opt === "stale") flags.push("optimized copy older than its source");
  else if (r.opt !== "fresh") flags.push(`optimized copy ${r.opt} (the app loads the source)`);
  if (loaded.triangles !== null && loaded.triangles > t.maxTriangles) flags.push(`${loaded.triangles} triangles > ${t.maxTriangles}`);
  if (loaded.texture && Math.max(loaded.texture.width, loaded.texture.height) > t.maxTexture) flags.push(`texture ${loaded.texture.width}x${loaded.texture.height} > ${t.maxTexture}`);
  if (loaded.primitives !== undefined && loaded.primitives > t.maxPrimitives) flags.push(`${loaded.primitives} primitives (draw calls a copy) > ${t.maxPrimitives}`);
  if (mb(loaded.bytes) > t.maxFileMB) flags.push(`${mb(loaded.bytes)} MB file > ${t.maxFileMB} MB`);
  return flags;
}

/**
 * The whole check. `webDir` is the repo's web/. Models are read in slices (JSON and picture heads
 * only), so all ~200 take about a second.
 */
export function checkAssets(webDir: string, opts: { only?: string; thresholds?: Partial<Thresholds> } = {}): AssetReport {
  const t = { ...DEFAULT_THRESHOLDS, ...opts.thresholds };
  const src = join(webDir, "public", "models");
  const optDir = join(webDir, "public", "models-opt");
  const manifestPath = join(webDir, "scripts", "assets", "manifest.json");
  const manifest = new Map<string, { kind?: string }>();
  try {
    const m = JSON.parse(readFileSync(manifestPath, "utf8")) as { assets?: Array<{ src: string; kind?: string }> };
    for (const a of m.assets ?? []) manifest.set(a.src, a);
  } catch (e) {
    throw new Error(`could not read ${manifestPath}: ${(e as Error).message}`);
  }
  const indexPath = join(optDir, "index.json");
  let listed = new Set<string>();
  const indexMissing = !existsSync(indexPath);
  if (!indexMissing) {
    try {
      listed = new Set((JSON.parse(readFileSync(indexPath, "utf8")) as { files?: string[] }).files ?? []);
    } catch {
      listed = new Set();
    }
  }
  const all = listGlbs(src);
  const match = onlyMatcher(opts.only);
  const files = all.filter(match);
  const results: ModelReport[] = files.map((file) => {
    const inManifest = manifest.has(file);
    const optPath = join(optDir, file);
    const optExists = existsSync(optPath);
    const isListed = listed.has(file);
    let info: GlbInfo | null = null;
    let optInfo: GlbInfo | null = null;
    let error: string | undefined;
    try {
      info = readGlb(join(src, file));
    } catch (e) {
      error = `source: ${(e as Error).message}`;
    }
    if (optExists) {
      try {
        optInfo = readGlb(optPath);
      } catch (e) {
        error = `${error ? `${error}; ` : ""}opt: ${(e as Error).message}`;
      }
    }
    const srcMtime = info?.mtimeMs ?? statSync(join(src, file)).mtimeMs;
    const opt: ModelReport["opt"] = !isListed ? (optExists ? "not listed" : "missing") : !optExists ? "listed, file missing" : (optInfo?.mtimeMs ?? 0) < srcMtime ? "stale" : "fresh";
    const loads: ModelReport["loads"] = isListed && optExists ? "opt" : "source";
    const loaded = loads === "opt" && optInfo ? optInfo : info;
    const r: ModelReport = {
      file,
      inManifest,
      ...(manifest.get(file)?.kind ? { kind: manifest.get(file)!.kind } : {}),
      loads,
      opt,
      sizeMB: mb(info?.size ?? statSync(join(src, file)).size),
      ...(optInfo ? { optSizeMB: mb(optInfo.size) } : {}),
      triangles: info?.stats.triangles ?? null,
      ...(info && info.stats.uniqueTriangles !== info.stats.triangles ? { uniqueTriangles: info.stats.uniqueTriangles } : {}),
      ...(optInfo ? { optTriangles: optInfo.stats.triangles } : {}),
      ...(info ? { meshes: info.stats.meshes, primitives: info.stats.primitives, materials: info.stats.materials, textures: info.stats.textures, largestTexture: texText(info.largestTexture) } : {}),
      ...(optInfo ? { optLargestTexture: texText(optInfo.largestTexture) } : {}),
      flags: [],
      ...(error ? { error } : {}),
    };
    r.flags = flagsOf(r, { triangles: loaded?.stats.triangles ?? null, texture: loaded?.largestTexture ?? null, bytes: loaded?.size ?? 0, primitives: loaded?.stats.primitives }, t);
    if (!inManifest) r.fix = FIX_MANIFEST;
    else if (opt !== "fresh") r.fix = FIX_ASSETS;
    return r;
  });
  const srcSet = new Set(all);
  const budget = (r: ModelReport) => r.flags.some((f) => / > /.test(f));
  return {
    models: all.length,
    checked: results.length,
    notInManifest: results.filter((r) => !r.inManifest).length,
    stale: results.filter((r) => r.opt === "stale").length,
    notOptimized: results.filter((r) => r.inManifest && r.opt !== "fresh" && r.opt !== "stale").length,
    overBudget: results.filter(budget).length,
    indexMissing,
    manifestOnly: [...manifest.keys()].filter((f) => !srcSet.has(f) && match(f)),
    orphanOpt: [...listed].filter((f) => !srcSet.has(f) && match(f)),
    thresholds: t,
    results,
  };
}

/** Problems first (most flags, then most triangles), then the rest by triangles. */
export function ranked(results: readonly ModelReport[]): ModelReport[] {
  return [...results].sort((a, b) => b.flags.length - a.flags.length || (b.triangles ?? 0) - (a.triangles ?? 0) || a.file.localeCompare(b.file));
}
