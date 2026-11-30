// web3d-world-kit MCP server (stdio). Stdout is the MCP channel: everything else goes to stderr.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { FRAME_BUDGETS, MODEL_BUDGETS } from "./budgets.mjs";
import { inspect, optimize, toktxVersion } from "./gltf.mjs";
import { creditsWrite, KNOWN, licenceAdd, licenceList } from "./licences.mjs";
import * as page from "./page.mjs";
import { thumbs } from "./thumbs.mjs";

console.log = console.error;
console.info = console.error;

const server = new McpServer({ name: "web3d-world-kit", version: "1.0.0" });

const LIMIT = 20_000;
function ok(value) {
  let text = JSON.stringify(value, null, 1);
  if (text.length > LIMIT) text = `${text.slice(0, LIMIT)}\n... (clipped at ${LIMIT} characters)`;
  return { content: [{ type: "text", text }] };
}
function fail(e) {
  return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
}
// Tools that change nothing in the user's project (they write only into the kit's own runs
// folder, or nothing), so a client can auto-approve them. The rest write files the caller names.
const READ_ONLY = new Set([
  "gltf_inspect", "toolchain_check", "licence_list",
  "page_open", "page_close", "page_info", "page_screenshot", "page_contact_sheet",
  "page_perf", "page_perf_top", "perf_compare", "page_find", "screenshot_diff",
]);
const tool = (name, description, schema, fn) =>
  server.tool(name, description, schema, {
    readOnlyHint: READ_ONLY.has(name),
    destructiveHint: false,
    openWorldHint: false,
  }, async (args) => {
    try {
      return ok(await fn(args));
    } catch (e) {
      return fail(e);
    }
  });

const kind = z.enum(Object.keys(MODEL_BUDGETS)).optional().describe("Budget to judge against. Default prop.");
const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const view = z.object({ pos: vec3, target: vec3, fov: z.number().optional(), label: z.string().optional() });
const pageId = z.string().optional().describe("Page id from page_open. Default: the last opened.");

// --- glTF ---------------------------------------------------------------------------------------

tool(
  "gltf_inspect",
  "Inspect a .glb/.gltf before it goes into a scene: triangles as drawn, draw-call estimate, materials (alpha mode, transmission), textures (size, format, GPU memory), size in metres, pivot (on the floor? centred?), skins, animations, extensions, and warnings against a budget (prop, furniture, tree, character, building, hero).",
  { path: z.string().describe("Absolute path to the model."), kind },
  ({ path, kind: k }) => inspect(path, k),
);

tool(
  "gltf_optimize",
  "Optimize a model for the web: dedup, prune, weld, optional simplify, textures resized to powers of two and compressed once (KTX2 via toktx; WebP if toktx is missing), meshopt geometry compression. Never instances, never re-compresses KTX2. Returns before/after and warnings. Writes atomically; never touches the input.",
  {
    input: z.string(),
    output: z.string(),
    textures: z.enum(["ktx2", "webp", "keep"]).optional(),
    maxTexture: z.number().int().min(64).max(8192).optional().describe("Largest texture side. Default 2048."),
    hero: z.boolean().optional().describe("Faces and close-ups: UASTC colour, 16-bit geometry. Default false."),
    simplifyRatio: z.number().min(0.01).max(1).optional().describe("Keep this share of triangles (skipped for skinned models)."),
    simplifyError: z.number().min(0).max(0.1).optional(),
    kind,
  },
  (a) => {
    if (a.input === a.output) throw new Error("output must differ from input: keep the source.");
    return optimize(a.input, a.output, a);
  },
);

tool(
  "gltf_thumbs",
  "Render a model from four views (front, side, 3/4, back 3/4) on a neutral studio light with a floor at y=0, tiled into one PNG. Shows orientation, floating or sunken origins, broken materials and see-through parts at a glance.",
  { path: z.string(), out: z.string().optional().describe("PNG path. Default <runs>/shots/<name>-thumbs.png."), tile: z.number().int().min(128).max(1024).optional() },
  async ({ path, out, tile }) => {
    const target = out ?? `${page.outDir()}/shots/${path.split(/[\\/]/).pop().replace(/\.(glb|gltf)$/i, "")}-thumbs.png`;
    await (await import("node:fs/promises")).mkdir((await import("node:path")).dirname(target), { recursive: true });
    return thumbs(path, target, { tile });
  },
);

tool("toolchain_check", "Which optional tools are installed: toktx (KTX2), Blender, Chrome. Says what each is for.", {}, async () => {
  const { execFile } = await import("node:child_process");
  const run = (cmd, args) => new Promise((res) => execFile(cmd, args, (e, so, se) => res(e ? null : (so || se).split("\n")[0].trim())));
  let chrome = null;
  try {
    chrome = (await import("./chrome.mjs")).findChrome();
  } catch {
    chrome = null;
  }
  return {
    toktx: (await toktxVersion()) ?? "missing: install KTX-Software (github.com/KhronosGroup/KTX-Software releases); without it textures fall back to WebP",
    blender: (await run(process.env.BLENDER || "blender", ["--version"])) ?? "missing: needed only for the Blender and baking skills",
    chrome: chrome ?? "missing: needed for gltf_thumbs and page tools",
    node: process.version,
  };
});

// --- Licences -----------------------------------------------------------------------------------

tool(
  "licence_add",
  `Record where an asset came from and its licence, in a JSON file in your project (one record per asset). Known licences: ${Object.keys(KNOWN).join(", ")}. Returns whether it is fine to ship.`,
  {
    file: z.string().describe("The project's licence file, e.g. <project>/assets/licences.json"),
    asset: z.string().describe("Path of the asset in the project"),
    source: z.string().describe("Poly Haven, ambientCG, Sketchfab, Rocketbox, own work..."),
    url: z.string().optional(),
    author: z.string().optional(),
    licence: z.string(),
    changes: z.string().optional().describe("What you changed (decimated, re-textured...)"),
  },
  licenceAdd,
);
tool("licence_list", "List every asset's licence record and flag problems (no redistribution, non-commercial, missing author).", { file: z.string() }, licenceList);
tool("credits_write", "Write a CREDITS.md from the licence file.", { file: z.string(), out: z.string() }, creditsWrite);

// --- Page: look and perf ------------------------------------------------------------------------

tool(
  "page_open",
  "Open your running three.js / React Three Fiber page (localhost or file only) in headless Chrome on this machine's GPU, and wait for window.__web3d (web3d-hook) to say ready. Returns the page id and the GPU.",
  { url: z.string(), width: z.number().int().optional(), height: z.number().int().optional(), scale: z.number().optional(), timeoutMs: z.number().int().optional() },
  page.openPage,
);
tool("page_close", "Close a page and its Chrome.", { page: pageId }, ({ page: p }) => page.closePage(p));
tool("page_info", "GPU, canvas size, pixel ratio, camera, shader programs, geometries, textures and their estimated memory.", { page: pageId }, page.pageInfo);
tool(
  "page_screenshot",
  "Screenshot the page, optionally from a held camera view {pos, target, fov?} in world units. Saves a PNG and returns its path.",
  { page: pageId, view: view.optional(), name: z.string().optional() },
  page.screenshot,
);
tool(
  "page_contact_sheet",
  "Shoot several camera views and tile them into one labelled PNG: the fastest way to judge a change from every side.",
  { page: pageId, views: z.array(view).min(1).max(16), cols: z.number().int().min(1).max(6).optional(), name: z.string().optional() },
  page.contactSheet,
);
tool(
  "page_perf",
  `Measure for some seconds after a warm-up: frame P50/P95/max, long frames (> 50 ms), draw calls and triangles per frame across EVERY pass (shadows and probes too), new shader programs, texture memory. Judged against a target: ${Object.keys(FRAME_BUDGETS).join(", ")}. Saves a JSON report for perf_compare.`,
  { page: pageId, seconds: z.number().min(1).max(60).optional(), warmupMs: z.number().int().min(0).max(30000).optional(), view: view.optional(), target: z.enum(Object.keys(FRAME_BUDGETS)).optional(), name: z.string().optional() },
  page.perf,
);
tool(
  "page_perf_top",
  "Who draws the frame: draw calls and triangles per object (and shadow share), grouped by object, name, parent, material or geometry, ranked. Use by=geometry to find instancing chances, by=material to find merges.",
  { page: pageId, seconds: z.number().min(0.25).max(30).optional(), by: z.enum(["object", "name", "parent", "material", "geometry"]).optional(), n: z.number().int().min(1).max(100).optional(), view: view.optional() },
  page.perfTop,
);
tool("perf_compare", "Compare two page_perf reports (paths): each metric, the change and the percent.", { a: z.string(), b: z.string() }, page.perfCompare);
tool("page_find", "Find scene objects by name substring: path, visibility, world position, triangles, material.", { page: pageId, name: z.string(), limit: z.number().int().optional() }, page.findObjects);
tool(
  "baseline_save",
  "Save a screenshot from a fixed view as a baseline PNG (with its view in a .json beside it), e.g. in your repo, for screenshot_diff later.",
  { page: pageId, view: view.optional(), path: z.string().describe("Where to keep it, ending in .png") },
  page.baselineSave,
);
tool(
  "screenshot_diff",
  "Shoot a baseline's view again and compare: changed percent, the box around the changes, pass or fail, and a diff PNG (changes red over grey). Animated things (water, sway, particles) change on their own: pause them or raise the threshold.",
  { page: pageId, path: z.string(), threshold: z.number().optional().describe("Percent allowed to change. Default 0.5."), tolerance: z.number().int().optional().describe("Per-channel difference ignored. Default 12.") },
  page.screenshotDiff,
);

process.on("SIGTERM", () => page.closeAll().finally(() => process.exit(0)));
process.on("SIGINT", () => page.closeAll().finally(() => process.exit(0)));
process.stdin.on("close", () => page.closeAll().finally(() => process.exit(0)));

await server.connect(new StdioServerTransport());
