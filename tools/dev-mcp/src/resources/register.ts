// MCP resources (polly-dev://…) and prompts. Resources are read-only views a client can attach:
// the guide, place ids, dev areas, scenarios, the run folder and the newest screenshot. Places and
// areas come from a static scan of the web source, plus what an open page says when one is open.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DevContext } from "../context.ts";
import { pagesOf } from "../page/browser.ts";
import { areas as pageAreas, readState } from "../page/hook.ts";
import { errorWords, runsRoot, scrub } from "../run.ts";
import { loadScenarios } from "../scenario/runner.ts";
import { PROMPTS } from "./prompts.ts";
import { newestFiles, newestRun, placeForms, runListing, scanDevAreas, spotIds } from "./read.ts";

const json = (uri: URL, value: unknown) => ({ contents: [{ uri: uri.href, mimeType: "application/json", text: scrub(JSON.stringify(value, null, 2)) }] });

export function register(server: McpServer, ctx: DevContext): void {
  const pages = pagesOf(ctx);
  const read = (rel: string) => readFileSync(join(ctx.repoRoot, rel), "utf8");
  /** The most recently opened page, or null; resources never fail for want of one. */
  const lastPage = () => pages.list().at(-1) ?? null;

  server.registerResource(
    "guide",
    "polly-dev://guide",
    { title: "polly-dev guide", description: "How to run, drive, look at and measure Polly with these tools (.kiro/steering/dev-mcp.md).", mimeType: "text/markdown" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: read(".kiro/steering/dev-mcp.md") }] }),
  );

  server.registerResource(
    "places",
    "polly-dev://places",
    { title: "Place ids", description: "Ids go_to, perf and screenshot views take: the spots, the id forms, and the studio plots an open page knows.", mimeType: "application/json" },
    async (uri) => {
      const src = read("web/src/office/map/mapModel.ts");
      const out: Record<string, unknown> = {
        source: "static (web/src/office/map/mapModel.ts)",
        spots: spotIds(src),
        forms: placeForms(src),
        examples: ["entrance:hq", "floor:0", "floor:27", "floor:28"],
        notes: { "floor:0": "HQ lobby", "floor:27": "CEO office and boardroom", "floor:28": "Meeting floor" },
      };
      const p = lastPage();
      if (p) {
        try {
          const deps = (await readState(p.page, "departments")) as { departments?: Array<{ plotId?: string | null; name?: string }> } | null;
          const plots = (deps?.departments ?? []).filter((d) => d.plotId).map((d) => ({ plotId: d.plotId, name: d.name, entrance: `entrance:${d.plotId}`, lobby: `tower:${d.plotId}:0` }));
          const player = (await readState(p.page, "player")) as { floor?: number | null; indoors?: boolean } | null;
          out.page = { id: p.id, studios: plots, player: { floor: player?.floor ?? null, indoors: player?.indoors ?? null } };
          out.source = `static plus page ${p.id}`;
        } catch (e) {
          out.page = { id: p.id, error: errorWords(e) };
        }
      } else out.page = "no page open: studio plot ids come from an open page (page_open)";
      return json(uri, out);
    },
  );

  server.registerResource(
    "areas",
    "polly-dev://areas",
    { title: "Dev areas", description: "Names state(area) takes: registerDevArea calls in web/src, and an open page's areas().", mimeType: "application/json" },
    async (uri) => {
      const found = scanDevAreas(join(ctx.repoRoot, "web", "src"));
      const out: Record<string, unknown> = { source: "static scan of web/src", areas: [...new Set(found.map((f) => f.area))], where: found };
      const p = lastPage();
      if (p) {
        try {
          out.page = { id: p.id, areas: await pageAreas(p.page) };
        } catch (e) {
          out.page = { id: p.id, error: errorWords(e) };
        }
      }
      return json(uri, out);
    },
  );

  server.registerResource(
    "scenarios",
    "polly-dev://scenarios",
    { title: "Scenarios", description: "The scenario files scenario_run takes, with tags and what each checks.", mimeType: "application/json" },
    async (uri) => {
      const { scenarios, broken } = loadScenarios();
      return json(uri, {
        scenarios: scenarios.map((s) => ({ id: s.id, name: s.name, tags: s.tags, description: s.description, stack: s.stack?.parts ?? [], steps: s.steps.map((st) => st.label) })),
        broken,
      });
    },
  );

  server.registerResource(
    "run",
    "polly-dev://run",
    { title: "Run folder", description: "The newest run folder: its latest screenshots, perf reports, logs and scenario reports (paths).", mimeType: "application/json" },
    async (uri) => {
      // The newest folder is this process's run once it has made one; reading never makes one.
      const dir = newestRun(runsRoot());
      return json(uri, dir ? runListing(dir) : { run: null, note: "no run folder yet: the first tool that writes makes one" });
    },
  );

  server.registerResource(
    "latest-shot",
    "polly-dev://shots/latest",
    { title: "Newest screenshot", description: "The newest PNG in the run's shots folder.", mimeType: "image/png" },
    async (uri) => {
      const dir = newestRun(runsRoot());
      const shot = dir ? newestFiles(join(dir, "shots"), (n) => n.endsWith(".png"), 1)[0] : undefined;
      if (!shot) return { contents: [{ uri: uri.href, mimeType: "text/plain", text: "No screenshot yet: call screenshot first." }] };
      return { contents: [{ uri: uri.href, mimeType: "image/png", blob: readFileSync(shot.path).toString("base64"), _meta: { path: shot.path, at: shot.at } }] };
    },
  );

  for (const p of PROMPTS) {
    const shape = Object.fromEntries(Object.entries(p.args).map(([k, d]) => [k, z.string().optional().describe(d)]));
    server.registerPrompt(p.name, { title: p.title, description: p.description, argsSchema: shape }, (args: Record<string, string | undefined>) => ({
      description: p.description,
      messages: [{ role: "user", content: { type: "text", text: p.text(args) } }],
    }));
  }
}
