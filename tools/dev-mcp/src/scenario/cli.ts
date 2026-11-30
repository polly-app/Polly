// `pnpm scenarios [id ...] [--tags perf] [--stop-on-fail]`: runs scenarios from a terminal with the
// same tool groups main.ts registers, built in-process (no MCP client). Prints a summary, writes the
// reports into a run folder, stops everything it started, and exits 1 when a scenario failed.
// Unlike the server, this may print to stdout: nothing reads it as MCP.

import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createContext } from "../context.ts";
import { errorWords } from "../run.ts";
import { installExitHooks, shutdownAndExit } from "../stack/spawn.ts";
import { registerAll } from "../tools.ts";
import { runScenarios } from "./runner.ts";

export type CliArgs = { names: string[]; tags: string[]; stopOnFail: boolean; help: boolean };

export function parseCliArgs(argv: string[]): CliArgs {
  const out: CliArgs = { names: [], tags: [], stopOnFail: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") out.help = true;
    else if (a === "--stop-on-fail") out.stopOnFail = true;
    else if (a === "--all") continue;
    else if (a === "--tags" || a === "--tag") out.tags.push(...(argv[++i] ?? "").split(",").filter(Boolean));
    else if (a.startsWith("--tags=")) out.tags.push(...a.slice(7).split(",").filter(Boolean));
    else if (a.startsWith("-")) throw new Error(`unknown option ${a}`);
    else out.names.push(a);
  }
  return out;
}

const USAGE = "usage: pnpm scenarios [id ...] [--tags perf] [--stop-on-fail]\n  no id: every untagged scenario, plus tagged ones matching --tags";

async function main(): Promise<number> {
  let args: CliArgs;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`${errorWords(e)}\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  const ctx = createContext();
  const server = new McpServer({ name: "polly-dev-scenarios", version: "0.1.0" });
  registerAll(server, ctx);
  const cleanup = async () => {
    for (const fn of ctx.shutdownHooks) {
      try {
        await fn();
      } catch (e) {
        console.error(`scenarios: cleanup failed: ${errorWords(e)}`);
      }
    }
    await ctx.stack.down().catch(() => undefined);
  };
  // Runs on Ctrl-C and on the normal exit below (shutdownAndExit): browsers closed, stack stopped.
  installExitHooks(cleanup);
  try {
    const r = await runScenarios(server, ctx, { names: args.names.length ? args.names : undefined, tags: args.tags, stopOnFail: args.stopOnFail });
    console.log(r.summary);
    console.log(`report: ${r.report}\njunit:  ${r.junit}`);
    return r.ok ? 0 : 1;
  } catch (e) {
    console.error(`scenarios: ${errorWords(e)}`);
    return 2;
  }
}

// Only when run as the entry point, so tests can import parseCliArgs.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void main().then((code) => shutdownAndExit(code));
}
