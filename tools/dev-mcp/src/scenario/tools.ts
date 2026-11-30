// Scenario tools: scenario_list, scenario_run. A scenario is a JSON file in
// tools/dev-mcp/scenarios/ that runs any of this server's tools in order and checks what they say
// (format.ts for the file, runner.ts for the run). `pnpm scenarios` runs the same from a terminal.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { StackContext } from "../context.ts";
import { DevError } from "../run.ts";
import { loadScenarios, runScenarios, SCENARIOS_DIR } from "./runner.ts";

export function register(server: McpServer, ctx: StackContext): void {
  server.registerTool(
    "scenario_list",
    { description: `The scenario files in ${SCENARIOS_DIR}: id, name, tags, what each checks, its stack and step count. Broken files are listed with their words.` },
    ctx.safe(async () => {
      const { scenarios, broken } = loadScenarios();
      return ctx.result({
        folder: SCENARIOS_DIR,
        scenarios: scenarios.map((s) => ({
          id: s.id,
          name: s.name,
          ...(s.tags.length ? { tags: s.tags } : {}),
          description: s.description,
          stack: s.stack ? s.stack.parts : [],
          ...(s.stack?.seed ? { seed: s.stack.seed } : {}),
          page: !!s.page,
          steps: s.steps.length,
        })),
        ...(broken.length ? { broken } : {}),
        note: "tagged scenarios (perf) run only when named or asked for by tag",
      });
    }),
  );

  server.registerTool(
    "scenario_run",
    {
      description:
        "Run scenarios: each starts its stack (the backend restarted on a fresh data folder of its own, seeded if it says so; web and server reused), opens its page, runs its steps through this server's tools and checks them. Returns pass or fail per step with ms, the failing step's words, screenshot paths (one is taken on failure), and the paths of report.json and junit.xml in <run>/scenarios/<time>/. Pages and bots a scenario made are closed after it; the stack stays up (stack_down to stop). Replaces a running backend.",
      inputSchema: {
        name: z.string().optional().describe("One scenario id (file name without .json) or name."),
        names: z.array(z.string()).optional().describe("Several, in this order."),
        all: z.boolean().optional().describe("Every untagged scenario, plus tagged ones matching tags. The default when no name is given."),
        tags: z.array(z.string()).optional().describe('Also run scenarios with these tags (e.g. ["perf"]).'),
        stopOnFail: z.boolean().optional().describe("Stop after the first failing scenario. Default false."),
      },
    },
    ctx.safe(async ({ name, names, all, tags, stopOnFail }) => {
      const list = [...(name ? [name] : []), ...(names ?? [])];
      if (all && list.length) throw new DevError("Pass all, or name/names, not both.");
      const r = await runScenarios(server, ctx, { names: list.length ? list : undefined, tags, stopOnFail });
      return ctx.result({
        ok: r.ok,
        passed: r.scenarios.filter((s) => s.ok).length,
        failed: r.scenarios.filter((s) => !s.ok).length,
        skipped: r.skipped,
        report: r.report,
        junit: r.junit,
        scenarios: r.scenarios.map((s) => ({
          id: s.id,
          ok: s.ok,
          ms: s.ms,
          ...(s.failed ? { failed: s.failed } : {}),
          ...(s.shots.length ? { shots: s.shots } : {}),
          steps: s.steps.map((st) => `${st.ok ? "ok" : "FAIL"} ${st.n}. ${st.label} ${st.ms} ms${st.error ? `: ${st.error}` : ""}${st.note ? ` (${st.note})` : ""}`),
          ...(s.notRun ? { notRun: s.notRun } : {}),
        })),
      });
    }),
  );
}
