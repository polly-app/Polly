// Saved pictures for screenshot_diff: `tools/dev-mcp/baselines/<name>.png` with a sidecar
// `<name>.json` naming how it was shot (view, debug view, frozen time, page size), so a diff
// shoots the same picture again. This folder is meant to be committed (it is outside the
// git-ignored `.runs/`).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DebugMode, DevCamera } from "../page/hook.ts";
import { DevError, PACKAGE_DIR } from "../run.ts";
import { shotName } from "./screenshot.ts";

export const BASELINE_DIR = join(PACKAGE_DIR, "baselines");

export type BaselineMeta = {
  name: string;
  savedAt: string;
  view: DevCamera | null;
  debug: DebugMode;
  freezeTime: number;
  size: { width: number; height: number; scale: number };
  gpu: string;
  renderer: string;
};

export const baselinePaths = (name: string, dir = BASELINE_DIR) => {
  const base = shotName(name);
  return { base, png: join(dir, `${base}.png`), json: join(dir, `${base}.json`) };
};

export function saveBaseline(png: Buffer, meta: BaselineMeta, dir = BASELINE_DIR): { png: string; json: string; replaced: boolean } {
  mkdirSync(dir, { recursive: true });
  const p = baselinePaths(meta.name, dir);
  const replaced = existsSync(p.png);
  writeFileSync(p.png, png);
  writeFileSync(p.json, `${JSON.stringify({ ...meta, name: p.base }, null, 2)}\n`);
  return { png: p.png, json: p.json, replaced };
}

export function loadBaseline(name: string, dir = BASELINE_DIR): { png: Buffer; meta: BaselineMeta | null; path: string } {
  const p = baselinePaths(name, dir);
  if (!existsSync(p.png)) throw new DevError(`No baseline "${p.base}" (looked at ${p.png}). Save one with baseline_save first.`);
  let meta: BaselineMeta | null = null;
  try {
    meta = JSON.parse(readFileSync(p.json, "utf8")) as BaselineMeta;
  } catch {
    // A PNG without its sidecar still diffs; the view must then be passed.
  }
  return { png: readFileSync(p.png), meta, path: p.png };
}
