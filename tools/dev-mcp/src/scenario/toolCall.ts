// Calls a tool registered on this McpServer by name, in-process, the way a client's tools/call
// would: the same input validation, the same handler, the same scrubbed JSON result. Scenarios use
// it so a step can be any tool without each group exporting its logic.
//
// The SDK (1.32) keeps registered tools in a private `_registeredTools` map and validates and runs
// them through `validateToolInput` and `executeToolHandler`. Those are not public API, so this is
// the one place that touches them; if the SDK changes shape the error says so.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { DevError, errorWords } from "../run.ts";

type Registered = { enabled: boolean; inputSchema?: unknown; handler: unknown };
type Internals = {
  _registeredTools?: Record<string, Registered>;
  validateToolInput?: (tool: Registered, args: unknown, name: string) => Promise<unknown>;
  executeToolHandler?: (tool: Registered, args: unknown, extra: unknown) => Promise<CallToolResult>;
};

export type ToolOutcome = {
  /** False when the tool failed (isError, or `ok: false` in its JSON). */
  ok: boolean;
  /** The result's text parsed as JSON, else the text itself. */
  json: unknown;
  text: string;
  /** The words of a failure: the result's `error`, else its text. */
  error?: string;
};

function internals(server: McpServer): Required<Internals> {
  const s = server as unknown as Internals;
  if (!s._registeredTools || typeof s.validateToolInput !== "function" || typeof s.executeToolHandler !== "function")
    throw new DevError("The MCP SDK no longer keeps tools where scenario/toolCall.ts looks (_registeredTools, validateToolInput, executeToolHandler). Update that adapter for the installed SDK.");
  return s as Required<Internals>;
}

/** Tool names registered on the server. */
export function toolNames(server: McpServer): string[] {
  return Object.keys(internals(server)._registeredTools).sort();
}

/** A result's text as an outcome. */
export function outcomeOf(result: CallToolResult): ToolOutcome {
  const text = result.content
    .filter((c): c is { type: "text"; text: string } => c.type === "text")
    .map((c) => c.text)
    .join("\n");
  let json: unknown = text;
  try {
    json = JSON.parse(text);
  } catch {
    // A clipped or plain-text result stays text.
  }
  const failedJson = !!json && typeof json === "object" && (json as { ok?: unknown }).ok === false;
  const ok = !result.isError && !failedJson;
  const error = ok ? undefined : typeof (json as { error?: unknown })?.error === "string" ? (json as { error: string }).error : text;
  return { ok, json, text, ...(error !== undefined ? { error } : {}) };
}

/** Calls tool `name` with `args` in-process; never throws for a tool's own failure. */
export async function callTool(server: McpServer, name: string, args: Record<string, unknown> = {}): Promise<ToolOutcome> {
  const s = internals(server);
  const tool = s._registeredTools[name];
  if (!tool) throw new DevError(`No tool "${name}". Tools: ${toolNames(server).join(", ")}.`);
  if (!tool.enabled) throw new DevError(`Tool "${name}" is disabled.`);
  let parsed: unknown;
  try {
    parsed = await s.validateToolInput(tool, args, name);
  } catch (e) {
    return { ok: false, json: null, text: errorWords(e), error: errorWords(e) };
  }
  const controller = new AbortController();
  // The handlers here read only their arguments; the request extras are stand-ins.
  const extra = {
    signal: controller.signal,
    requestId: `scenario-${Date.now()}`,
    sendNotification: async () => undefined,
    sendRequest: async () => {
      throw new DevError("a scenario step cannot send requests to a client");
    },
  };
  try {
    return outcomeOf(await s.executeToolHandler(tool, parsed, extra));
  } catch (e) {
    return { ok: false, json: null, text: errorWords(e), error: errorWords(e) };
  }
}
