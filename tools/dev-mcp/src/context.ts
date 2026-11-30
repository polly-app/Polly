// DevContext: the one object every tool group gets in `register(server, ctx)`.
//
// Later tool groups (page, look, perf, agents, peers) depend on this shape. Keep it stable; add,
// do not rename.
//
//   ctx.repoRoot              absolute repo root (POLLY_REPO_ROOT, else ../.. from tools/dev-mcp)
//   ctx.run()                 this process's run folder (created on first call, last 10 kept):
//                               { id, dir, data, shots, perf, logs, media }, all absolute paths.
//                               Put every file a tool writes under one of these.
//   ctx.stack.backend()       { url: "http://127.0.0.1:<port>", token } or null when not running.
//                               The token is for HTTP `Authorization: Bearer` and `/ws?token=`;
//                               it is registered with scrub(), so it never shows in a result.
//   ctx.stack.requireBackend()  same, but throws a DevError ("call stack_up first") when down.
//   ctx.stack.webUrl() / requireWeb()        the Vite dev server, "http://localhost:5173".
//   ctx.stack.serverUrl() / requireServer()  the multiplayer server, "http://localhost:8787".
//   ctx.log.add(source, text, level?)  record a log line; source is "backend" | "web" | "server"
//                               | "page:<id>" | "bot:<id>" | "polly-dev". Lines are scrubbed and
//                               also appended to <run>/logs/<source>.log.
//   ctx.log.since(t?, { level?, source? })  lines at or after epoch ms `t`, oldest first;
//                               `level` is the minimum (debug < info < warn < error); `source`
//                               matches exactly or by prefix ("page" matches "page:1").
//   ctx.onShutdown(fn)        cleanup run before polly-dev exits (close Chrome, drop bots).
//                               Stack children are killed after these run, and on any exit.
//   ctx.result(value, max?)   a tool result: JSON, scrubbed, clipped (run.ts jsonResult).
//   ctx.fail(message, extra?) a failed result in words (run.ts errorResult).
//   ctx.safe(handler)         wrap a tool handler so a throw becomes ctx.fail(message).
//   ctx.addSecret(s)          make scrub() remove `s` everywhere (owner keys, invite codes).
//   ctx.assertLocalUrl(url)   throws unless the url is 127.0.0.1/localhost (requirement 11.1).
//
// A DevError's message is shown to the dev agent as-is; throw one for anything it can fix.

import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { addSecret, assertLocalUrl, errorResult, jsonResult, newRun, pruneRuns, REPO_ROOT, runsRoot, safe, scrub, type Run } from "./run.ts";
import { Stack } from "./stack/stack.ts";

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogLine = { t: number; source: string; level: LogLevel; text: string };

export interface LogSink {
  add(source: string, text: string, level?: LogLevel): void;
  since(t?: number, opts?: { level?: LogLevel; source?: string }): LogLine[];
}

export type BackendAddress = { url: string; token: string };

export interface StackHandle {
  backend(): BackendAddress | null;
  requireBackend(): BackendAddress;
  webUrl(): string | null;
  requireWeb(): string;
  serverUrl(): string | null;
  requireServer(): string;
}

export interface DevContext {
  repoRoot: string;
  run(): Run;
  stack: StackHandle;
  log: LogSink;
  onShutdown(fn: () => Promise<void> | void): void;
  result: typeof jsonResult;
  fail: typeof errorResult;
  safe: typeof safe;
  addSecret: typeof addSecret;
  assertLocalUrl: typeof assertLocalUrl;
}

/** The stack group gets the concrete Stack (to start and stop it); everyone else the handle. */
export interface StackContext extends DevContext {
  stack: Stack;
  /** Prune old runs again (stack_up does this, per the design). */
  pruneRuns(): void;
  /** Cleanups registered with onShutdown, for main.ts. */
  shutdownHooks: Array<() => Promise<void> | void>;
}

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const MAX_LINES = 5000;

/** A guess at a raw output line's level. */
export function levelOf(text: string, fallback: LogLevel = "info"): LogLevel {
  if (/\b(error|exception|traceback|fatal|uncaught)\b/i.test(text)) return "error";
  if (/\bwarn(ing)?\b/i.test(text)) return "warn";
  if (/\bdebug\b/i.test(text)) return "debug";
  return fallback;
}

export function createLogSink(run: () => Run): LogSink {
  const lines: LogLine[] = [];
  return {
    add(source, text, level) {
      const line: LogLine = { t: Date.now(), source, level: level ?? levelOf(text), text: scrub(text) };
      lines.push(line);
      if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
      try {
        appendFileSync(join(run().logs, `${source.replace(/[^A-Za-z0-9_-]/g, "_")}.log`), `${new Date(line.t).toISOString()} ${line.level} ${line.text}\n`);
      } catch {
        // A log file we cannot write is not worth failing a tool over.
      }
    },
    since(t = 0, opts = {}) {
      const min = RANK[opts.level ?? "debug"];
      const src = opts.source;
      return lines.filter(
        (l) => l.t >= t && RANK[l.level] >= min && (!src || l.source === src || l.source.startsWith(`${src}:`)),
      );
    },
  };
}

export function createContext(): StackContext {
  let current: Run | null = null;
  const run = () => (current ??= newRun());
  const log = createLogSink(run);
  const shutdownHooks: Array<() => Promise<void> | void> = [];
  const ctx: StackContext = {
    repoRoot: REPO_ROOT,
    run,
    log,
    stack: undefined as unknown as Stack,
    onShutdown: (fn) => void shutdownHooks.push(fn),
    shutdownHooks,
    pruneRuns: () => void pruneRuns(runsRoot()),
    result: jsonResult,
    fail: errorResult,
    safe,
    addSecret,
    assertLocalUrl,
  };
  ctx.stack = new Stack(ctx);
  return ctx;
}
