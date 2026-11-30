// polly-dev: a dev-only stdio MCP server for the coding agent (spec .kiro/specs/dev-mcp).
// Started by Kiro with `pnpm --dir tools/dev-mcp start`. Never part of a build or the app.
// Stdout is the MCP channel: log with ctx.log or console.error, never console.log.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createContext } from "./context.ts";
import { errorWords } from "./run.ts";
import { installExitHooks, shutdownAndExit } from "./stack/spawn.ts";
import { registerAll } from "./tools.ts";

const ctx = createContext();
installExitHooks(async () => {
  for (const fn of ctx.shutdownHooks) {
    try {
      await fn();
    } catch (e) {
      console.error(`polly-dev: shutdown hook failed: ${errorWords(e)}`);
    }
  }
});

const server = new McpServer({ name: "polly-dev", version: "0.1.0" });
registerAll(server, ctx);

const transport = new StdioServerTransport();
// The client went away (stdin closed): stop everything we started, then exit (requirement 2.9).
process.stdin.on("end", () => void shutdownAndExit(0));
transport.onclose = () => void shutdownAndExit(0);
await server.connect(transport);
console.error("polly-dev: ready on stdio");
