// scene tools: scene_query and pick (the office scene, through the page hook's scene.query and
// scene.pick), and asset_check (the model files against the asset pipeline, Node only).

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DevContext } from "../context.ts";
import { pagesOf } from "../page/browser.ts";
import { pick, sceneQuery } from "../page/hook.ts";
import { DevError } from "../run.ts";
import { checkAssets, DEFAULT_THRESHOLDS, FIX_ASSETS, FIX_MANIFEST, ranked } from "./assets.ts";

const pageArg = z.string().optional().describe("Page id from page_open. Default: the most recently opened page.");

export function register(server: McpServer, ctx: DevContext): void {
  const pages = pagesOf(ctx);

  server.registerTool(
    "scene_query",
    {
      description:
        "Objects in the office scene by name (substring, or /regex/flags), three.js type, and/or distance from a point (nearest first). Each: id, name, type, short path, world position and bbox (min, max, size), visible and shown (with ancestors), triangles, materials, lightMap/aoMap (counts for groups), userData keys, collision (a built mesh collider, and interior blockers of the current floor overlapping its box), building and floor. Give at least one of name, near, type.",
      inputSchema: {
        page: pageArg,
        name: z.string().min(1).optional().describe('Substring of the object name (any case), or "/regex/flags".'),
        near: z
          .object({ x: z.number(), y: z.number().optional(), z: z.number(), radius: z.number().positive().max(2000) })
          .optional()
          .describe("World metres; without y the distance is on the ground plane."),
        type: z.string().min(1).optional().describe('three.js type (Mesh, InstancedMesh, Group, SkinnedMesh...) or "mesh", "light", "camera" for the kind.'),
        shownOnly: z.boolean().optional().describe("Only objects drawn now (visible with every ancestor). Default false."),
        limit: z.number().int().min(1).max(200).optional().describe("Default 20."),
      },
    },
    ctx.safe(async ({ page, name, near, type, shownOnly, limit }) => {
      if (!name && !near && !type) throw new DevError("Give name, near or type.");
      const entry = pages.get(page);
      const found = await sceneQuery(entry.page, { name, near, type, shownOnly, limit });
      return ctx.result({ ok: true, page: entry.id, ...(found as object) }, 30_000);
    }),
  );

  server.registerTool(
    "pick",
    {
      description:
        "Raycast from the office camera through a point of the page and return what it hits, nearest first, one row per object: distance, hit point and normal, the hit face's material, instanceId, plus the scene_query fields. x, y are CSS pixels of the page (as in a screenshot at scale 1: divide a PNG pixel by the page scale); or ndc [-1..1, -1..1] with y up. Hidden objects are skipped unless all.",
      inputSchema: {
        page: pageArg,
        x: z.number().optional().describe("CSS pixels from the page's left."),
        y: z.number().optional().describe("CSS pixels from the page's top."),
        ndc: z.tuple([z.number().min(-1).max(1), z.number().min(-1).max(1)]).optional().describe("Normalized device coordinates instead of x, y (0, 0 is the centre)."),
        limit: z.number().int().min(1).max(50).optional().describe("Default 5."),
        all: z.boolean().optional().describe("Include hidden objects (hidden floors stay mounted). Default false."),
      },
    },
    ctx.safe(async ({ page, x, y, ndc, limit, all }) => {
      const entry = pages.get(page);
      let at: Parameters<typeof pick>[1];
      if (ndc) at = { ndc, limit, all };
      else if (x !== undefined && y !== undefined) at = { x, y, limit, all };
      else throw new DevError("Give x and y (CSS pixels), or ndc.");
      const hits = await pick(entry.page, at);
      return ctx.result({ ok: true, page: entry.id, ...(hits as object) }, 30_000);
    }),
  );

  server.registerTool(
    "asset_check",
    {
      description: `Check the model files, no page needed: every GLB in web/public/models against web/scripts/assets/manifest.json and web/public/models-opt (index.json lists the copies the app loads; others load the source). Reports models missing from the manifest (pnpm assets skips them), optimized copies missing or older than their source, and per model: file size, triangles (default scene, GPU instances counted), meshes, primitives (draw calls a copy), materials, textures, largest texture (from the PNG/JPEG/KTX2/WebP header), for the source and the optimized copy. Flags what the app loads over the thresholds. Problems first. Saves the full report in the run's perf folder.`,
      inputSchema: {
        only: z.string().optional().describe('Substring of the path, or a glob ("characters/*.glb", "**/desk*").'),
        limit: z.number().int().min(1).max(500).optional().describe("Rows returned (problems first). Default 30; the saved report has all."),
        maxTriangles: z.number().int().positive().optional().describe(`Default ${DEFAULT_THRESHOLDS.maxTriangles}.`),
        maxTexture: z.number().int().positive().optional().describe(`Largest texture side in pixels. Default ${DEFAULT_THRESHOLDS.maxTexture}.`),
        maxFileMB: z.number().positive().optional().describe(`Default ${DEFAULT_THRESHOLDS.maxFileMB}.`),
        maxPrimitives: z.number().int().positive().optional().describe(`Primitives (draw calls a copy). Default ${DEFAULT_THRESHOLDS.maxPrimitives}.`),
      },
    },
    ctx.safe(async ({ only, limit, maxTriangles, maxTexture, maxFileMB, maxPrimitives }) => {
      const web = join(ctx.repoRoot, "web");
      const report = checkAssets(web, { only, thresholds: { ...(maxTriangles ? { maxTriangles } : {}), ...(maxTexture ? { maxTexture } : {}), ...(maxFileMB ? { maxFileMB } : {}), ...(maxPrimitives ? { maxPrimitives } : {}) } });
      const rows = ranked(report.results);
      const path = join(ctx.run().perf, "asset-check.json");
      writeFileSync(path, `${JSON.stringify({ at: new Date().toISOString(), only: only ?? null, ...report, results: rows }, null, 2)}\n`);
      const fixes = [
        ...(report.notInManifest ? [`${report.notInManifest} not in the manifest: ${FIX_MANIFEST}`] : []),
        ...(report.stale + report.notOptimized || report.indexMissing ? [`${report.stale} stale and ${report.notOptimized} not optimized${report.indexMissing ? " (no models-opt/index.json)" : ""}: ${FIX_ASSETS}`] : []),
        ...(report.overBudget ? [`${report.overBudget} over a threshold: see #3d-assets (reject or decimate; textures <= 2K)`] : []),
      ];
      const { results: _r, ...summary } = report;
      return ctx.result(
        {
          ok: true,
          path,
          ...summary,
          ...(fixes.length ? { fix: fixes } : {}),
          shown: Math.min(rows.length, limit ?? 30),
          results: rows.slice(0, limit ?? 30),
        },
        40_000,
      );
    }),
  );
}
