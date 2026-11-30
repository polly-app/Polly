// Stack tools: stack_up, stack_down, stack_status (spec dev-mcp, requirement 2).

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { StackContext } from "../context.ts";
import { FAKE_NAMES } from "./fakes.ts";
import { PART_NAMES } from "./stack.ts";

export function register(server: McpServer, ctx: StackContext): void {
  server.registerTool(
    "stack_up",
    {
      description:
        "Start Polly's local stack and return each part's address when ready: backend (random 127.0.0.1 port, fresh token, own data folder under the run folder), web (Vite on 5173), server (the multiplayer server's local runner on 8787). A Polly server already on 5173/8787 is reused (owned: false) and never stopped. All fakes are on unless named in fakes.off. seed starts the backend from a saved office (seed_list).",
      inputSchema: {
        parts: z.array(z.enum(PART_NAMES)).optional().describe("Default: all three."),
        fakes: z
          .object({ off: z.array(z.string()).optional().describe(`Fakes to turn off, by env name or alias: ${FAKE_NAMES.join(", ")} (practice, voice, sandbox, apps, images, companion).`) })
          .optional(),
        dataDir: z.string().optional().describe("Backend data folder (POLLY_DATA_DIR). Default: <run>/data. Never the app's own folder unless you pass it."),
        webPort: z.number().int().min(1024).max(65535).optional().describe("Port for the web dev server. Default 5173 (Vite's strict port)."),
        seed: z.string().optional().describe("A seed from seed_list: copied into the data folder before the backend starts, only when that folder is fresh (empty)."),
      },
    },
    ctx.safe(async (args) => ctx.result(await ctx.stack.up(args))),
  );

  server.registerTool(
    "stack_down",
    { description: "Stop every process polly-dev started (whole process groups), and only those. Reused servers keep running." },
    ctx.safe(async () => ctx.result(await ctx.stack.down())),
  );

  server.registerTool(
    "stack_status",
    { description: "What runs, where, since when, whether polly-dev owns it, and the fakes in use." },
    ctx.safe(async () => ctx.result(await ctx.stack.status())),
  );
}
