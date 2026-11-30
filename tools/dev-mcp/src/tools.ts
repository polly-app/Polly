// Every tool group polly-dev serves, in one list, so the MCP server (main.ts) and the scenario
// CLI (scenario/cli.ts) always offer the same tools. A new group is added here only.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { register as registerAgents } from "./agents/tools.ts";
import type { StackContext } from "./context.ts";
import { register as registerLook } from "./look/tools.ts";
import { register as registerPage } from "./page/tools.ts";
import { register as registerPeers } from "./peers/tools.ts";
import { register as registerPerf } from "./perf/tools.ts";
import { register as registerResources } from "./resources/register.ts";
import { register as registerSeeds } from "./scenario/seedTools.ts";
import { register as registerScenarios } from "./scenario/tools.ts";
import { register as registerScene } from "./scene/tools.ts";
import { register as registerStack } from "./stack/tools.ts";

export function registerAll(server: McpServer, ctx: StackContext): void {
  registerStack(server, ctx);
  registerPage(server, ctx);
  registerLook(server, ctx);
  registerPerf(server, ctx);
  registerScene(server, ctx);
  registerAgents(server, ctx);
  registerPeers(server, ctx);
  registerSeeds(server, ctx);
  registerResources(server, ctx);
  // Last: scenarios call every tool registered above by name.
  registerScenarios(server, ctx);
}
