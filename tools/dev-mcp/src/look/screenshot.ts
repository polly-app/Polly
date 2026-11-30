// One picture of a page: settle, an optional named camera, an optional frozen clock and debug
// view, a PNG, then the follow camera, the clock and normal drawing again (requirements 6.1-6.4).

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PageEntry } from "../page/browser.ts";
import { type DebugMode, debugView, type DevCamera, freeze, settle, unfreeze, view, type ViewResult } from "../page/hook.ts";
import { DevError } from "../run.ts";

/** A file-safe shot name. */
export const shotName = (name: string): string => name.replace(/\.png$/i, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(0, 80) || "shot";

export const viewLabel = (v: DevCamera): string =>
  typeof v === "string" ? v : "place" in v ? `place:${v.place}` : `free ${JSON.stringify(v.pos)}→${JSON.stringify(v.target)}`;

export type Shot = { png: Buffer; view: ViewResult | null; settledMs: number; cameraStill: boolean; hiddenUi: number; debug?: { mode: DebugMode; note: string; changed: number }; frozen?: { time: number; notFrozen?: string[] } };

/**
 * The clock time repeatable shots freeze at (baselines and diffs), so time-based motion (bobbing
 * markers, shader time) lands the same in both pictures.
 */
export const SHOT_TIME = 60;

export type ShootOptions = {
  element?: string;
  view?: DevCamera;
  settleMs?: number;
  keepUi?: boolean;
  debug?: DebugMode;
  /** Hold the office clock for the shot; a number fixes the clock's elapsed time (seconds). */
  freeze?: boolean | number;
};

/** The dev-only panels a shot hides unless `keepUi`: the "Interior (dev)" panel and the perf overlay. */
export const DEV_UI_SELECTORS = [".dev-panel", ".perf-overlay"];
const HIDE_STYLE_ID = "__polly-shot-hide";

/** Hides the dev panels with one style tag; returns how many elements it hid. */
export async function hideDevUi(page: PageEntry["page"]): Promise<number> {
  return page.evaluate(
    ({ id, selectors }) => {
      if (!document.getElementById(id)) {
        const style = document.createElement("style");
        style.id = id;
        style.textContent = `${selectors.join(", ")} { visibility: hidden !important; }`;
        document.head.appendChild(style);
      }
      return document.querySelectorAll(selectors.join(", ")).length;
    },
    { id: HIDE_STYLE_ID, selectors: DEV_UI_SELECTORS },
  );
}

export const restoreDevUi = (page: PageEntry["page"]) => page.evaluate((id) => document.getElementById(id)?.remove(), HIDE_STYLE_ID);

/**
 * Takes the picture. Always hands the camera back to `follow` when a view was set, and undoes a
 * debug view and a freeze, even when the shot fails.
 */
export async function shoot(entry: PageEntry, opts: ShootOptions): Promise<Shot> {
  const timeoutMs = opts.settleMs ?? (entry.gpu === "swiftshader" ? 120_000 : 20_000);
  const t0 = Date.now();
  let v: ViewResult | null = null;
  let hiddenUi = 0;
  const debug = opts.debug && opts.debug !== "none" ? opts.debug : undefined;
  let frozen: Shot["frozen"];
  let shown: Shot["debug"];
  try {
    let s = await settle(entry.page, { timeoutMs });
    if (opts.view !== undefined) {
      v = await view(entry.page, opts.view);
      s = await settle(entry.page, { timeoutMs, frames: 5 });
    }
    const settledMs = Date.now() - t0;
    // Freeze after settling: loading and the camera ease are done, so the held frame is the final one.
    if (opts.freeze !== undefined && opts.freeze !== false) {
      const f = await freeze(entry.page, typeof opts.freeze === "number" ? { time: opts.freeze } : {});
      frozen = { time: f.time, notFrozen: f.notFrozen };
    }
    if (debug) shown = await debugView(entry.page, debug);
    if (frozen || debug) await settle(entry.page, { timeoutMs, frames: 3, stillMs: 0 });
    if (!opts.keepUi) hiddenUi = await hideDevUi(entry.page);
    let png: Buffer;
    if (opts.element) {
      const el = entry.page.locator(opts.element).first();
      if ((await el.count()) === 0) throw new DevError(`No element matches "${opts.element}".`);
      png = await el.screenshot({ type: "png", timeout: 15_000 });
    } else png = await entry.page.screenshot({ type: "png", timeout: 30_000 });
    return { png, view: v, settledMs, cameraStill: s.cameraStill, hiddenUi, ...(shown ? { debug: shown } : {}), ...(frozen ? { frozen } : {}) };
  } finally {
    if (debug) await debugView(entry.page, "none").catch(() => undefined);
    if (opts.freeze !== undefined && opts.freeze !== false) await unfreeze(entry.page).catch(() => undefined);
    if (!opts.keepUi) await restoreDevUi(entry.page).catch(() => undefined);
    if (opts.view !== undefined) await view(entry.page, "follow").catch(() => undefined);
  }
}

/** Writes a PNG under the run's shots folder; returns its absolute path. */
export function saveShot(dir: string, entry: PageEntry, png: Buffer, name?: string): string {
  entry.shots++;
  const path = join(dir, `${shotName(name ?? `${entry.id}-${String(entry.shots).padStart(3, "0")}`)}.png`);
  writeFileSync(path, png);
  return path;
}
