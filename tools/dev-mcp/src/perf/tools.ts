// perf tools (spec dev-mcp, requirement 7): perf, benchmark, perf_compare, and perf_top (who draws
// the frame, per object, from the page hook's perf.top).
//
// Every result says it is headless Chrome and names the renderer (7.5). On SwiftShader perf and
// benchmark refuse to run (design "Probe findings": under 1 fps, the numbers mean nothing).
// Reports are saved as JSON under the run's perf folder; perf_compare reads two of them.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Page } from "playwright-core";
import { z } from "zod";
import type { DevContext } from "../context.ts";
import { shotName } from "../look/screenshot.ts";
import { type PageEntry, pagesOf } from "../page/browser.ts";
import { goTo, hookWords, perfSample, perfTop, player, settle } from "../page/hook.ts";
import { DevError } from "../run.ts";
import { BUDGETS, checkSample, type PerfSample, type Where } from "./budgets.ts";
import { compareMetrics, compareTable, type Metrics, metricsOfBenchmark, metricsOfSample } from "./compare.ts";
import { compactGroup, GROUP_BY, type GroupBy, perFrame, topDraws } from "./top.ts";

const pageArg = z.string().optional().describe("Page id from page_open. Default: the most recently opened page.");

function requireGpu(entry: PageEntry, tool: string): void {
  if (entry.gpu === "swiftshader")
    throw new DevError(`${tool} refuses to run on SwiftShader (renderer "${entry.renderer}"): under 1 fps, its numbers mean nothing. Chrome found no Metal renderer; stills only.`);
}

const headless = (entry: PageEntry) => ({ headless: true, renderer: entry.renderer, note: "headless Chrome, not a real display" });

/** The page's benchmark with options (the hook passes them on to perf/benchmarkRun.ts). */
async function runBenchmark(page: Page, opts: { seed?: number; tower?: string | null; timeoutMs?: number }): Promise<unknown> {
  try {
    return await page.evaluate(
      (o) => {
        const h = (window as unknown as { __polly?: { perf: { benchmark(o: unknown): Promise<unknown> } } }).__polly;
        if (!h) throw new Error("NO_HOOK");
        return h.perf.benchmark(o);
      },
      opts,
    );
  } catch (e) {
    const words = hookWords(e);
    if (words.includes("NO_HOOK")) throw new DevError("benchmark: the page has no window.__polly (it loads only with ?dev on the dev server).");
    throw new DevError(`benchmark: ${words}`);
  }
}

function saveReport(ctx: DevContext, name: string, report: unknown): string {
  const path = join(ctx.run().perf, `${shotName(name)}.json`);
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
  return path;
}

/** A saved report by name (in this run's perf folder) or by path. */
function loadReport(ctx: DevContext, ref: string): { path: string; label: string; metrics: Metrics; where?: string } {
  const path = isAbsolute(ref) || ref.includes("/") ? resolve(ctx.repoRoot, ref) : join(ctx.run().perf, `${shotName(ref)}.json`);
  if (!existsSync(path)) throw new DevError(`No saved report "${ref}" (looked at ${path}). Pass a name perf or benchmark returned, or a path.`);
  let raw: { name?: string; metrics?: Metrics; where?: string };
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new DevError(`${path} is not JSON.`);
  }
  if (!raw.metrics || typeof raw.metrics !== "object") throw new DevError(`${path} has no "metrics": not a report saved by perf or benchmark.`);
  return { path, label: raw.name ?? ref, metrics: raw.metrics, where: raw.where };
}

export function register(server: McpServer, ctx: DevContext): void {
  const pages = pagesOf(ctx);
  let saved = 0;

  server.registerTool(
    "perf",
    {
      description: `Measure the page for some seconds: draw calls and triangles (every pass, shadows and probes included), frame time P50/P95/max, long frames over ${BUDGETS.longFrameMs} ms, new shader programs, texture memory. Each number carries its #3d-performance budget (outdoors or indoors from state('player').indoors) and says within or over. place: go_to it first. Always settles, then waits warmupMs (default 2 s) before sampling. Saves the report as JSON in the run's perf folder (name it for perf_compare). Headless Chrome; refuses on SwiftShader.`,
      inputSchema: {
        page: pageArg,
        seconds: z.number().min(1).max(60).optional().describe("Default 5."),
        place: z.union([z.string().min(1), z.object({ agent: z.string().min(1) })]).optional().describe("A go_to place first, e.g. plaza or floor:28."),
        name: z.string().max(80).optional().describe("Report name. Default <page>-perf-<n>."),
        warmupMs: z.number().int().min(0).max(30_000).optional().describe("Wait after settling, before sampling, so shader compiles and long frames from loading are not counted. Default 2000."),
      },
    },
    ctx.safe(async ({ page, seconds, place, name, warmupMs }) => {
      const entry = pages.get(page);
      requireGpu(entry, "perf");
      let arrived: unknown = null;
      if (place !== undefined) arrived = await goTo(entry.page, place);
      await settle(entry.page, { timeoutMs: 20_000 });
      const warmup = warmupMs ?? 2000;
      await entry.page.waitForTimeout(warmup);
      // A short sample first gives the program count when measuring starts.
      const before = (await perfSample(entry.page, 0.5)) as PerfSample;
      const s = (await perfSample(entry.page, seconds ?? 5)) as PerfSample;
      const p = await player(entry.page);
      const where: Where = p.indoors ? "indoors" : "outdoors";
      const checked = checkSample(s, where, before.programs);
      const reportName = name ?? `${entry.id}-perf-${++saved}`;
      const report = {
        kind: "perf",
        name: reportName,
        at: new Date().toISOString(),
        page: entry.id,
        ...headless(entry),
        where,
        warmupMs: warmup,
        floor: p.floor,
        pos: p.pos,
        ...(arrived ? { arrived } : {}),
        budgets: checked,
        sample: s,
        metrics: metricsOfSample(s, checked),
      };
      const path = saveReport(ctx, reportName, report);
      const { metrics: _m, sample: _s, ...shown } = report;
      return ctx.result({ ok: true, path, ...shown, frames: s.frames, fps: s.fps, frameMs: s.frameMs, dpr: s.dpr, size: s.size });
    }),
  );

  server.registerTool(
    "perf_top",
    {
      description:
        "Who draws the frame: for a few frames every draw of the office renderer (main pass, shadow maps, probes and render targets) is counted against the object that made it, then grouped (by object, name, nearest named parent, material, or geometry for instancing) and ranked by draw calls and by triangles, per frame. Each row: name, short path, material, objects and instances, calls and triangles (shadow and other passes split out), visible/in-frustum, world position, building and floor. place: go_to first. Saves the full per-object report in the run's perf folder. Counts are exact on any GPU (no timing).",
      inputSchema: {
        page: pageArg,
        place: z.union([z.string().min(1), z.object({ agent: z.string().min(1) })]).optional().describe("A go_to place first, e.g. plaza or floor:28."),
        warmupMs: z.number().int().min(0).max(30_000).optional().describe("Wait after settling, before counting. Default 2000."),
        seconds: z.number().min(0.25).max(30).optional().describe("Count for this long. Default 2."),
        frames: z.number().int().min(1).max(600).optional().describe("Count exactly this many frames instead of seconds."),
        by: z.enum(GROUP_BY).optional().describe("Group key. Default object."),
        n: z.number().int().min(1).max(100).optional().describe("Rows per list. Default 20."),
        name: z.string().max(80).optional().describe("Report name. Default <page>-top-<n>."),
      },
    },
    ctx.safe(async ({ page, place, warmupMs, seconds, frames, by, n, name }) => {
      const entry = pages.get(page);
      let arrived: unknown = null;
      if (place !== undefined) arrived = await goTo(entry.page, place);
      await settle(entry.page, { timeoutMs: entry.gpu === "swiftshader" ? 120_000 : 20_000 });
      const warmup = warmupMs ?? 2000;
      await entry.page.waitForTimeout(warmup);
      const top = await perfTop(entry.page, { seconds: frames ? undefined : (seconds ?? 2), frames });
      const p = await player(entry.page);
      const group: GroupBy = by ?? "object";
      const rows = n ?? 20;
      const ranked = topDraws(top.objects, { by: group, n: rows, frames: top.frames });
      const reportName = name ?? `${entry.id}-top-${++saved}`;
      const totals = perFrame(top.totals, top.frames);
      const report = {
        kind: "perf_top",
        name: reportName,
        at: new Date().toISOString(),
        page: entry.id,
        ...headless(entry),
        warmupMs: warmup,
        floor: p.floor,
        indoors: p.indoors,
        pos: p.pos,
        ...(arrived ? { arrived } : {}),
        frames: top.frames,
        seconds: top.seconds,
        perFrame: totals,
        by: group,
        // Every grouping in the file, so a second look needs no second count.
        tops: Object.fromEntries(GROUP_BY.map((g) => [g, topDraws(top.objects, { by: g, n: 100, frames: top.frames })])),
        objects: top.objects,
        dropped: top.dropped,
      };
      const path = saveReport(ctx, reportName, report);
      return ctx.result(
        {
          ok: true,
          path,
          frames: top.frames,
          seconds: top.seconds,
          perFrame: totals,
          by: group,
          groups: ranked.groups,
          objects: top.objects.length + top.dropped,
          byCalls: ranked.byCalls.map(compactGroup),
          byTriangles: ranked.byTriangles.map(compactGroup),
          where: p.indoors ? `indoors, floor ${p.floor}` : "outdoors",
          ...(top.leftWrapped ? { warning: "renderBufferDirect was wrapped again by something else during the count; polly-dev's wrapper was left as a pass-through until reload" } : {}),
          note: "per frame; calls and tris include every pass, shadowCalls/otherCalls are the shadow-map and render-target shares. Headless Chrome; counts do not depend on the GPU.",
        },
        40_000,
      );
    }),
  );

  server.registerTool(
    "benchmark",
    {
      description:
        "Run the perf overlay's benchmark (perf/benchmarkRun.ts: the scripted outdoor, walk-in and ride path) on the page and return its report; saved as JSON in the run's perf folder. Takes minutes. Headless Chrome; refuses on SwiftShader.",
      inputSchema: {
        page: pageArg,
        seed: z.number().int().optional().describe("Default 1."),
        tower: z.string().optional().describe("A department tower plot id to ride instead of the HQ."),
        timeoutMs: z.number().int().min(10_000).max(1_800_000).optional().describe("Default 10 minutes."),
        name: z.string().max(80).optional().describe("Report name. Default <page>-bench-<n>."),
      },
    },
    ctx.safe(async ({ page, seed, tower, timeoutMs, name }) => {
      const entry = pages.get(page);
      requireGpu(entry, "benchmark");
      const t0 = Date.now();
      const result = (await runBenchmark(entry.page, { seed, tower: tower ?? null, timeoutMs })) as { report: unknown; partial: boolean };
      const reportName = name ?? `${entry.id}-bench-${++saved}`;
      const report = { kind: "benchmark", name: reportName, at: new Date().toISOString(), page: entry.id, ...headless(entry), partial: result.partial, ms: Date.now() - t0, report: result.report, metrics: metricsOfBenchmark(result.report) };
      const path = saveReport(ctx, reportName, report);
      const { metrics: _m, ...shown } = report;
      return ctx.result({ ok: true, path, ...shown });
    }),
  );

  server.registerTool(
    "perf_compare",
    {
      description: "Two saved perf or benchmark reports side by side: each metric for a and b, the change (b - a) and the percent. a and b: report names from this run, or paths to report JSON.",
      inputSchema: { a: z.string().min(1), b: z.string().min(1) },
    },
    ctx.safe(async ({ a, b }) => {
      const ra = loadReport(ctx, a);
      const rb = loadReport(ctx, b);
      const rows = compareMetrics(ra.metrics, rb.metrics);
      const labels = { a: ra.where ? `${ra.label} (${ra.where})` : ra.label, b: rb.where ? `${rb.label} (${rb.where})` : rb.label };
      return ctx.result({ ok: true, a: { name: ra.label, path: ra.path, where: ra.where }, b: { name: rb.label, path: rb.path, where: rb.where }, table: compareTable(rows, labels), rows, headless: true });
    }),
  );
}
