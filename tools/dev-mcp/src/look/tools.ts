// look tools (spec dev-mcp, requirement 6): screenshot, contact_sheet, and the repeatable-shot and
// motion tools on top of them: baseline_save, screenshot_diff, clip.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import sharp from "sharp";
import { z } from "zod";
import type { DevContext } from "../context.ts";
import { pagesOf } from "../page/browser.ts";
import { DEBUG_MODES, type DebugMode, type DevCamera } from "../page/hook.ts";
import { parseSteps, runStep, type Step } from "../page/steps.ts";
import { DevError, errorWords } from "../run.ts";
import { loadBaseline, saveBaseline } from "./baseline.ts";
import { clipStrip, encodeClip, startRecording } from "./clip.ts";
import { contactSheet } from "./contactSheet.ts";
import { diffImages, diffPasses } from "./diff.ts";
import { hideDevUi, restoreDevUi, saveShot, SHOT_TIME, shoot, shotName, viewLabel } from "./screenshot.ts";

const vec = z.union([z.tuple([z.number(), z.number(), z.number()]), z.object({ x: z.number(), y: z.number(), z: z.number() })]);
const camera = z
  .union([z.string().min(1), z.object({ place: z.string().min(1) }), z.object({ pos: vec, target: vec })])
  .describe('"follow", "place:<id>" (or { place }) for the shot a player gets landing there, or { pos, target } in world metres.');
const pageArg = z.string().optional().describe("Page id from page_open. Default: the most recently opened page.");
const debugArg = z
  .enum(DEBUG_MODES)
  .describe(
    "A debug view for the shot, undone after: wireframe (exact), collision (interior blockers and walls exact; outdoor mesh colliders as world boxes, queued ones missing), overdraw (approximate: additive, no depth test), lightmap or ao (that map only, unlit; dark slate = none), normals (approximate: cut-outs solid), none.",
  );
const sheetView = z.union([camera, z.object({ view: camera, debug: debugArg.optional() })]);

/** contact_sheet's view items: a camera, or { view, debug } for its own debug view. */
const viewOf = (v: unknown, fallback?: DebugMode): { cam: DevCamera; debug?: DebugMode } =>
  v && typeof v === "object" && "view" in v ? { cam: (v as { view: DevCamera }).view, debug: (v as { debug?: DebugMode }).debug ?? fallback } : { cam: v as DevCamera, debug: fallback };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function register(server: McpServer, ctx: DevContext): void {
  const pages = pagesOf(ctx);

  server.registerTool(
    "screenshot",
    {
      description:
        "Wait for loading to settle (no pending files, a few frames drawn), optionally set a named camera, save a PNG under the run's shots folder and return its absolute path. The follow camera is restored after. The dev panel and perf overlay are hidden during the shot unless keepUi. element: a DOM selector for a picture of one panel. debug: a debug view for this shot only. freeze: hold the office clock still for the shot.",
      inputSchema: {
        page: pageArg,
        element: z.string().optional().describe("CSS selector; the first match is shot."),
        view: camera.optional(),
        name: z.string().max(80).optional().describe("File name (no folder). Default <page>-<n>."),
        keepUi: z.boolean().optional().describe('Keep the "Interior (dev)" panel and the perf overlay in the shot. Default false (true with element).'),
        debug: debugArg.optional(),
        freeze: z.boolean().optional().describe("Hold the clock (useFrame deltas 0, elapsedTime fixed) for the shot; performance.now timers, CSS and video still run."),
      },
    },
    ctx.safe(async ({ page, element, view, name, keepUi, debug, freeze }) => {
      const entry = pages.get(page);
      const shot = await shoot(entry, { element, view: view as DevCamera | undefined, keepUi: keepUi ?? element !== undefined, debug, freeze });
      const path = saveShot(ctx.run().shots, entry, shot.png, name);
      const meta = await sharp(shot.png).metadata();
      return ctx.result({
        ok: true,
        page: entry.id,
        path,
        width: meta.width,
        height: meta.height,
        view: shot.view ?? "follow",
        settledMs: shot.settledMs,
        cameraStill: shot.cameraStill,
        hiddenDevUi: shot.hiddenUi,
        ...(shot.debug ? { debug: shot.debug } : {}),
        ...(shot.frozen ? { frozen: shot.frozen } : {}),
        gpu: entry.gpu,
      });
    }),
  );

  server.registerTool(
    "contact_sheet",
    {
      description:
        "Shoot several camera views of one page (each settled, then the follow camera back) and tile them into one labelled PNG; returns its absolute path. debug applies to every view; a view given as { view, debug } has its own.",
      inputSchema: {
        page: pageArg,
        views: z.array(sheetView).min(1).max(16),
        cols: z.number().int().min(1).max(8).optional().describe("Default: 2 up to 4 views, else 3."),
        name: z.string().max(80).optional().describe("File name. Default <page>-sheet-<n>."),
        debug: debugArg.optional(),
        freeze: z.boolean().optional().describe("Hold the clock for each shot."),
      },
    },
    ctx.safe(async ({ page, views, cols, name, debug, freeze }) => {
      const entry = pages.get(page);
      const items = views.map((v) => viewOf(v, debug));
      const shots: Buffer[] = [];
      for (const { cam, debug: d } of items) {
        try {
          shots.push((await shoot(entry, { view: cam, debug: d, freeze })).png);
        } catch (e) {
          return ctx.fail(`view ${viewLabel(cam)}: ${(e as Error).message}`, { shot: shots.length });
        }
      }
      const labels = items.map(({ cam, debug: d }) => (d && d !== "none" ? `${viewLabel(cam)} · ${d}` : viewLabel(cam)));
      const sheet = await contactSheet(shots, { cols, labels });
      const path = saveShot(ctx.run().shots, entry, sheet.png, name ?? `${entry.id}-sheet-${entry.shots + 1}`);
      return ctx.result({ ok: true, page: entry.id, path, width: sheet.layout.width, height: sheet.layout.height, cols: sheet.layout.cols, rows: sheet.layout.rows, views: labels });
    }),
  );

  server.registerTool(
    "baseline_save",
    {
      description:
        "Save a repeatable picture as tools/dev-mcp/baselines/<name>.png (committed with the code) for screenshot_diff: the view is set, the clock is frozen at a fixed time, an optional debug view is on, dev panels hidden. A sidecar <name>.json keeps the view, debug view and page size so the diff shoots the same picture. Replaces a baseline of the same name.",
      inputSchema: {
        name: z.string().min(1).max(80).describe("Baseline name, e.g. lobby-entrance."),
        page: pageArg,
        view: camera.optional().describe("Default follow. A fixed { pos, target } or place:<id> view repeats best."),
        debug: debugArg.optional(),
      },
    },
    ctx.safe(async ({ name, page, view, debug }) => {
      const entry = pages.get(page);
      const cam = (view as DevCamera | undefined) ?? "follow";
      const shot = await shoot(entry, { view: cam, debug, freeze: SHOT_TIME });
      const saved = saveBaseline(shot.png, { name, savedAt: new Date().toISOString(), view: cam, debug: debug ?? "none", freezeTime: SHOT_TIME, size: entry.size, gpu: entry.gpu, renderer: entry.renderer });
      return ctx.result({
        ok: true,
        page: entry.id,
        path: saved.png,
        meta: saved.json,
        replaced: saved.replaced,
        view: viewLabel(cam),
        debug: debug ?? "none",
        frozenAt: SHOT_TIME,
        ...(cam === "follow" ? { note: "the follow camera depends on where the player stands and faces; a fixed view repeats better" } : {}),
      });
    }),
  );

  server.registerTool(
    "screenshot_diff",
    {
      description:
        "Shoot the baseline's picture again (its view and debug view, clock frozen at the same time) and compare it with tools/dev-mcp/baselines/<name>.png per pixel with a small tolerance. Writes the new shot and a diff PNG (changed pixels red over the greyed shot, their bounding box in yellow) to the run's shots folder. Returns the changed percent, the box of the changes and pass/fail against threshold. Not frozen, so it can show as change: performance.now timers, CSS, video, and state summed from frame deltas (foliage and water sway, walking agents) which holds still but is not reset between shots.",
      inputSchema: {
        name: z.string().min(1).max(80).describe("A baseline saved with baseline_save."),
        page: pageArg,
        view: camera.optional().describe("Override the baseline's saved view."),
        threshold: z.number().min(0).max(100).optional().describe("Most changed pixels, percent, that still pass. Default 0.5."),
        tolerance: z.number().int().min(0).max(255).optional().describe("Channel difference (0 to 255) still counted as the same. Default 12."),
      },
    },
    ctx.safe(async ({ name, page, view, threshold, tolerance }) => {
      const entry = pages.get(page);
      const base = loadBaseline(name);
      const cam = (view as DevCamera | undefined) ?? base.meta?.view ?? null;
      if (cam === null) throw new DevError(`Baseline "${name}" has no sidecar JSON with its view; pass view.`);
      const size = base.meta?.size;
      if (size && (size.width !== entry.size.width || size.height !== entry.size.height || size.scale !== entry.size.scale))
        throw new DevError(`Baseline "${name}" was shot at ${size.width}x${size.height} scale ${size.scale}; page ${entry.id} is ${entry.size.width}x${entry.size.height} scale ${entry.size.scale}. Open a page of that size (page_open width/height/scale).`);
      const debug = base.meta?.debug ?? "none";
      const shot = await shoot(entry, { view: cam, debug, freeze: base.meta?.freezeTime ?? SHOT_TIME });
      let diff;
      try {
        diff = await diffImages(base.png, shot.png, tolerance ?? 12);
      } catch (e) {
        throw new DevError(errorWords(e));
      }
      const limit = threshold ?? 0.5;
      const stem = shotName(`${name}-${entry.id}`);
      const shots = ctx.run().shots;
      const current = join(shots, `${stem}-current.png`);
      const diffPath = join(shots, `${stem}-diff.png`);
      writeFileSync(current, shot.png);
      writeFileSync(diffPath, diff.png);
      const pass = diffPasses(diff.stats, limit);
      return ctx.result({
        ok: true,
        pass,
        changedPct: diff.stats.pct,
        threshold: limit,
        changed: diff.stats.changed,
        total: diff.stats.total,
        bbox: diff.stats.bbox,
        maxDelta: diff.stats.maxDelta,
        tolerance: tolerance ?? 12,
        baseline: base.path,
        current,
        diff: diffPath,
        view: viewLabel(cam),
        debug,
        ...(base.meta && base.meta.gpu !== entry.gpu ? { warning: `baseline shot on ${base.meta.gpu}, this page is ${entry.gpu}: pixels will differ` } : {}),
      });
    }),
  );

  server.registerTool(
    "clip",
    {
      description:
        "Record a short clip of the page (Chrome's screencast; repeated screenshots on WebKit) while optional do-style steps run, resampled to fps. Writes an animated WebP (or GIF) and a strip PNG of 6 frames labelled with their time to the run's shots folder; look at the strip. Recording lasts seconds, or until the steps finish (20 s at most). Dev panels hidden unless keepUi.",
      inputSchema: {
        page: pageArg,
        seconds: z.number().min(0.5).max(20).optional().describe("Default 5."),
        fps: z.number().int().min(1).max(30).optional().describe("Default 10."),
        steps: z.array(z.unknown()).max(100).optional().describe("do steps to run during the clip, e.g. [{ key: \"KeyW\", ms: 2000 }]."),
        name: z.string().max(80).optional().describe("File name. Default <page>-clip-<n>."),
        width: z.number().int().min(240).max(1920).optional().describe("Frame width in pixels. Default 720."),
        format: z.enum(["webp", "gif"]).optional().describe("Default webp (smaller)."),
        keepUi: z.boolean().optional(),
      },
    },
    ctx.safe(async ({ page, seconds, fps, steps, name, width, format, keepUi }) => {
      const entry = pages.get(page);
      const parsed: Step[] = steps && steps.length ? parseSteps(steps) : [];
      const secs = seconds ?? 5;
      const rate = fps ?? 10;
      const w = width ?? 720;
      const fmt = format ?? "webp";
      if (!keepUi) {
        await hideDevUi(entry.page);
        // Let the page paint without the panels first: the screencast's first frame can be the last paint.
        await entry.page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
      }
      const done: Array<{ step: number; kind: string; result?: unknown }> = [];
      let failed: string | null = null;
      let rec;
      let t0 = 0;
      let length = secs;
      try {
        rec = await startRecording(entry.page, { fps: rate, width: w });
        t0 = Date.now() / 1000;
        const run = (async () => {
          for (const [i, s] of parsed.entries()) {
            try {
              const result = await runStep(entry.page, s);
              done.push({ step: i + 1, kind: s.kind, ...(result !== null && result !== undefined ? { result } : {}) });
            } catch (e) {
              failed = `step ${i + 1} (${s.kind}) failed: ${errorWords(e)}`;
              return;
            }
          }
        })();
        // At least `seconds`; longer while steps still run, up to 20 s in all.
        await Promise.all([sleep(secs * 1000), Promise.race([run, sleep(20_000)])]);
        length = Math.min(20, Date.now() / 1000 - t0);
      } finally {
        if (!keepUi) await restoreDevUi(entry.page).catch(() => undefined);
      }
      const frames = await rec.stop();
      if (frames.length === 0) return ctx.fail("No frames were recorded (is the page painting?).", { mode: rec.mode });
      const stem = shotName(name ?? `${entry.id}-clip-${++entry.shots}`);
      const shots = ctx.run().shots;
      const clip = await encodeClip(frames, { t0, seconds: length, fps: rate, width: w, format: fmt });
      const strip = await clipStrip(frames, { t0, seconds: length, fps: rate, count: 6 });
      const clipPath = join(shots, `${stem}.${fmt}`);
      const stripPath = join(shots, `${stem}-strip.png`);
      writeFileSync(clipPath, clip.data);
      writeFileSync(stripPath, strip);
      return ctx.result({
        ok: failed === null,
        page: entry.id,
        clip: clipPath,
        strip: stripPath,
        seconds: Math.round(length * 10) / 10,
        fps: rate,
        frames: clip.frames,
        captured: frames.length,
        distinct: clip.distinct,
        size: { width: clip.width, height: clip.height },
        mode: rec.mode,
        ...(parsed.length ? { steps: done } : {}),
        ...(failed ? { error: failed } : {}),
        ...(clip.distinct < clip.frames / 2 ? { note: "fewer distinct frames than slots: the page painted slower than fps (repeated frames fill the gaps)" } : {}),
      });
    }),
  );
}
