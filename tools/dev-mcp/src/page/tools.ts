// page tools (spec dev-mcp, requirements 3-5): page_open, page_close, go_to, do, state, logs.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { codeHint } from "@polly/net";
import type { Page } from "playwright-core";
import { z } from "zod";
import type { DevContext, LogLevel } from "../context.ts";
import { pageJoinQuery, type SharedOffice, sharedOffice } from "../peers/tools.ts";
import { DevError, errorWords } from "../run.ts";
import { ENGINES, pagesOf, type PageEntry } from "./browser.ts";
import { goTo, readState, settle, waitForHook, whenReady } from "./hook.ts";
import { parseSteps, runStep, STEP_HELP } from "./steps.ts";

const pageArg = z.string().optional().describe("Page id from page_open. Default: the most recently opened page.");

/** The office URL for a page: `?skipIntro&dev&backend=…&token=…` plus the caller's query. */
export function officeUrl(web: string, backend: { url: string; token: string } | null, query?: string): string {
  const parts = ["skipIntro", "dev"];
  if (backend) parts.push(`backend=${encodeURIComponent(backend.url)}`, `token=${encodeURIComponent(backend.token)}`);
  const extra = (query ?? "").replace(/^[?&]+/, "");
  if (extra) parts.push(extra);
  return `${web.replace(/\/+$/, "")}/office.html?${parts.join("&")}`;
}

/**
 * The query that joins office_share's office: `join=<code>` (pageJoinQuery) and `server=<url>`, since
 * multiplayer/config.ts takes the page's own origin on any port but 5173 (polly-dev's web is 5183).
 */
export function joinQuery(office: Pick<SharedOffice, "server"> | null, join: string | null): string {
  if (!office || !join) throw new DevError("page_open join: no shared office yet. Call office_share first (needs stack_up server).");
  return `${join}&server=${encodeURIComponent(office.server)}`;
}

/** Answers the page's JoinPrompt (multiplayer/InvitePane.tsx) with a name and waits until the session is live. */
async function joinOffice(page: Page, name: string, timeoutMs: number): Promise<{ status: string; people: number; peers: number }> {
  const card = page.locator(".mp-join-card");
  await card.waitFor({ state: "visible", timeout: timeoutMs }).catch(() => {
    throw new DevError("page_open join: the page showed no join prompt (.mp-join-card).");
  });
  await card.locator("input").fill(name);
  await card.locator("button[type=submit]").click();
  const t0 = Date.now();
  for (;;) {
    const mp = (await readState(page, "multiplayer")) as { status: string; people: unknown[]; peers: number; error: string | null };
    if (mp.status === "live") return { status: mp.status, people: mp.people.length, peers: mp.peers };
    if (Date.now() - t0 > timeoutMs) throw new DevError(`page_open join: the session is "${mp.status}" after ${timeoutMs} ms${mp.error ? `: ${mp.error}` : ""}.`);
    await page.waitForTimeout(250);
  }
}

/** The page_open note on what kind of page this is. */
export function pageNote(entry: Pick<PageEntry, "engine" | "gpu">): string {
  if (entry.engine === "webkit")
    return `headless Playwright WebKit (near the app's WKWebView, not it)${entry.gpu === "metal" ? "" : "; no Apple/Metal renderer, so perf and benchmark refuse to run"}; no fake mic or camera files (those are Chrome flags)`;
  return entry.gpu === "swiftshader" ? "SwiftShader: under 1 fps; stills only, perf and benchmark refuse to run" : "headless Chrome, ANGLE Metal";
}

export function register(server: McpServer, ctx: DevContext): void {
  const pages = pagesOf(ctx);

  server.registerTool(
    "page_open",
    {
      description:
        "Open the office in its own headless Chrome (fake mic tone and camera card per page; engine webkit for Playwright's WebKit instead) at <web>/office.html?skipIntro&dev&backend=…&token=…, wait until window.__polly says ready, and return the page id, load and ready times, the GPU path and any console errors on the way. Needs stack_up web (backend optional: without it the page shows demo data). join: true joins office_share's office (stack_up server, office_share first).",
      inputSchema: {
        query: z.string().optional().describe('Extra query, e.g. "perf" or "a=1&b=2".'),
        join: z.boolean().optional().describe("Join office_share's office: adds ?join=<code>&server=<local multiplayer server>, answers the join prompt with the page's name and waits until the session is live. The code shows as codeHint only."),
        width: z.number().int().min(320).max(3840).optional().describe("CSS pixels. Default 1440."),
        height: z.number().int().min(240).max(2160).optional().describe("CSS pixels. Default 813."),
        scale: z.number().min(1).max(3).optional().describe("Device scale factor. Default 2."),
        name: z.string().max(40).optional().describe("A label for the page (shown on its camera card)."),
        timeoutMs: z.number().int().min(5000).max(300_000).optional().describe("Ready timeout. Default 90 s (240 s on SwiftShader)."),
        engine: z.enum(ENGINES).optional().describe(`Default chrome. webkit: Playwright's WebKit (must be installed once: \`pnpm exec playwright-core install webkit\` in tools/dev-mcp); no fake mic or camera.`),
      },
    },
    ctx.safe(async (args) => {
      const web = ctx.stack.requireWeb();
      ctx.assertLocalUrl(web);
      const backend = ctx.stack.backend();
      const office = args.join ? sharedOffice() : null;
      const query = args.join ? [joinQuery(office, pageJoinQuery()), args.query].filter(Boolean).join("&") : args.query;
      const url = officeUrl(web, backend, query);
      const entry = await pages.launch({ name: args.name, width: args.width ?? 1440, height: args.height ?? 813, scale: args.scale ?? 2, engine: args.engine });
      const source = `page:${entry.id}`;
      const t0 = Date.now();
      const timeoutMs = args.timeoutMs ?? (entry.gpu === "swiftshader" ? 240_000 : 90_000);
      const errorsSoFar = () => ctx.log.since(t0, { source, level: "error" }).map((l) => l.text);
      try {
        await entry.page.goto(url, { waitUntil: "load", timeout: 60_000 });
        const loadMs = Date.now() - t0;
        await waitForHook(entry.page, 30_000);
        await whenReady(entry.page, Math.max(timeoutMs - (Date.now() - t0), 5000));
        const readyMs = Date.now() - t0;
        ctx.log.add("polly-dev", `page ${entry.id} ready in ${readyMs} ms`);
        const joined = office ? { ...(await joinOffice(entry.page, entry.name, 20_000)), server: office.server, codeHint: codeHint(office.code) } : undefined;
        return ctx.result({
          ok: true,
          id: entry.id,
          name: entry.name,
          url,
          size: entry.size,
          engine: entry.engine,
          gpu: entry.gpu,
          renderer: entry.renderer,
          backend: backend ? backend.url : "none (demo data)",
          loadMs,
          readyMs,
          ...(joined ? { joined } : {}),
          consoleErrors: errorsSoFar(),
          note: pageNote(entry),
        });
      } catch (e) {
        const errs = errorsSoFar();
        await pages.close(entry.id).catch(() => undefined);
        return ctx.fail(`page_open failed: ${errorWords(e)}`, { consoleErrors: errs });
      }
    }),
  );

  server.registerTool(
    "page_close",
    { description: "Close one page and its Chrome.", inputSchema: { id: z.string().describe("Page id from page_open.") } },
    ctx.safe(async ({ id }) => {
      await pages.close(id);
      return ctx.result({ ok: true, closed: id, open: pages.list().map((p) => p.id) });
    }),
  );

  server.registerTool(
    "go_to",
    {
      description:
        'Teleport the player through the map\'s own teleport and resolve on arrival. place: a place id from map/mapModel.ts ("spawn", "plaza", "scooter", "entrance:hq", "entrance:<plotId>", "floor:<level>", "tower:<plotId>:<level>") or { agent: id }.',
      inputSchema: { page: pageArg, place: z.union([z.string().min(1), z.object({ agent: z.string().min(1) })]) },
    },
    ctx.safe(async ({ page, place }) => {
      const p = pages.get(page);
      const t0 = Date.now();
      const arrived = await goTo(p.page, place);
      // The camera's arrival ease runs on after the body lands: let it finish before the next shot.
      await settle(p.page, { timeoutMs: p.gpu === "swiftshader" ? 120_000 : 20_000 });
      const r3 = (n: number) => Math.round(n * 1000) / 1000;
      return ctx.result({ ok: true, page: p.id, place: arrived.place, level: arrived.level, x: r3(arrived.x), z: r3(arrived.z), ms: Date.now() - t0 });
    }),
  );

  server.registerTool(
    "do",
    {
      description: `Run steps in order through real keyboard and mouse input, stopping at the first that fails. Steps: ${STEP_HELP}. Keys are KeyboardEvent.code names (KeyW, Tab, Escape). walkTo holds W and steers until within 0.5 m (default 10 s). look turns the camera by mouse drag toward a world point. wait.until polls state(area) until path equals the value (default 10 s).`,
      inputSchema: { page: pageArg, steps: z.array(z.record(z.string(), z.unknown())).min(1).max(100) },
    },
    ctx.safe(async ({ page, steps }) => {
      const p = pages.get(page);
      const parsed = parseSteps(steps);
      const done: Array<{ step: number; kind: string; result?: unknown }> = [];
      const t0 = Date.now();
      for (const [i, s] of parsed.entries()) {
        try {
          const result = await runStep(p.page, s);
          done.push({ step: i + 1, kind: s.kind, ...(result !== null && result !== undefined ? { result } : {}) });
        } catch (e) {
          return ctx.fail(`step ${i + 1} (${s.kind}) failed: ${errorWords(e)}`, { page: p.id, done });
        }
      }
      return ctx.result({ ok: true, page: p.id, steps: done, ms: Date.now() - t0 });
    }),
  );

  server.registerTool(
    "state",
    {
      description:
        "What the page thinks, as JSON from window.__polly.state: one area (player, tablet, map, meeting, voice, multiplayer, games, departments, agents) or all. Clipped to a size limit, marked when clipped.",
      inputSchema: { page: pageArg, area: z.string().optional().describe("Default: every area.") },
    },
    ctx.safe(async ({ page, area }) => {
      const p = pages.get(page);
      const value = await readState(p.page, area);
      return ctx.result({ page: p.id, ...(area ? { area } : {}), state: value });
    }),
  );

  server.registerTool(
    "logs",
    {
      description:
        'Log lines, oldest first, each tagged with its source: page console and page errors ("page:<id>"), "backend", "web", "server", "bot:<id>", "polly-dev". The last 200 matching lines.',
      inputSchema: {
        since: z.union([z.number(), z.string()]).optional().describe("Epoch ms or an ISO time. Default: all."),
        level: z.enum(["debug", "info", "warn", "error"]).optional().describe("Minimum level. Default debug."),
        source: z.string().optional().describe('Exact source or a prefix ("page" matches every page).'),
      },
    },
    ctx.safe(async ({ since, level, source }) => {
      const t = typeof since === "string" ? Date.parse(since) : since;
      if (t !== undefined && !Number.isFinite(t)) throw new DevError(`since: "${since}" is not a time (epoch ms or ISO).`);
      const lines = ctx.log.since(t, { level: level as LogLevel | undefined, source });
      const shown = lines.slice(-200);
      return ctx.result({
        count: lines.length,
        ...(lines.length > shown.length ? { dropped: lines.length - shown.length } : {}),
        lines: shown.map((l) => ({ t: new Date(l.t).toISOString(), source: l.source, level: l.level, text: l.text })),
        now: Date.now(),
      });
    }),
  );
}
