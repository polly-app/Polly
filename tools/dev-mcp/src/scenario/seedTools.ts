// Seed tools: seed_list, seed_save (seeds.ts). stack_up({ seed }) applies one.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { StackContext } from "../context.ts";
import { DevError } from "../run.ts";
import { listSeeds, saveSeed, SEEDS_DIR } from "./seeds.ts";

export function register(server: McpServer, ctx: StackContext): void {
  server.registerTool(
    "seed_list",
    { description: `Saved backend data folders in ${SEEDS_DIR}: name, what it is, when saved, file count. stack_up({ seed }) starts the backend from one.` },
    ctx.safe(async () => ctx.result({ folder: SEEDS_DIR, seeds: listSeeds().map(({ path: _p, ...s }) => s) })),
  );

  server.registerTool(
    "seed_save",
    {
      description:
        "Save a backend data folder as seeds/<name>/data (seed.json beside it says what was left out). Left out: logs, uploads, chat images and files, temp/lock/socket files, binaries, files over 512 KB, the secrets vault, phone setup, share links, the companion's scratch folders, files named like keys or secrets, and any file still holding key-shaped text. Secret-named JSON fields (apiKey, token, secret, password…) are removed. Paths into the data folder are saved as ${POLLY_DATA_DIR}. A live folder is fine: each file is read whole.",
      inputSchema: {
        name: z.string().describe("Lowercase letters, digits and dashes."),
        from: z.string().optional().describe('"current" (default): the running backend\'s data folder. Or a data folder path.'),
        description: z.string().max(200).optional().describe("One line: what office this is."),
        replace: z.boolean().optional().describe("Overwrite a seed of the same name. Default false."),
      },
    },
    ctx.safe(async ({ name, from = "current", description, replace }) => {
      let source: string;
      if (from === "current") {
        const dir = ctx.stack.currentDataDir();
        if (!dir) throw new DevError("No backend is running from polly-dev. Call stack_up (parts: ['backend']) first, or pass from: <data folder path>.");
        source = dir;
      } else source = from;
      const r = saveSeed(name, source, { replace, description });
      return ctx.result({ ok: true, ...r, from: source });
    }),
  );
}
