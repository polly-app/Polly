// The web part: `pnpm --dir web dev` (Vite, strict port 5173), ready on HTTP 200 /office.html.
// A Polly dev server already on 5173 is reused and never killed (requirement 2.6).

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { LogSink } from "../context.ts";
import { DevError, lastLines } from "../run.ts";
import { probe, waitFor, type Probe } from "./probe.ts";
import { pnpmCommand, spawnGroup, stopChild, type Child } from "./spawn.ts";

export const WEB_PORT = 5173;
export const WEB_URL = `http://localhost:${WEB_PORT}`;

/** True when `/office.html` answered like Polly's office page. */
export const looksLikePollyWeb = (p: Probe | null): boolean => !!p && p.status === 200 && /Polly Office|src\/office\/main\.tsx/.test(p.body);

export type PartStarted = { child: Child | null; url: string; notes: string[] };

/** Finds a running Polly part on `url` to reuse; throws when something else holds the port. */
export async function reuseIfRunning(name: string, port: number, check: () => Promise<Probe | null>, looksLikePolly: (p: Probe | null) => boolean): Promise<boolean> {
  const p = await check();
  if (!p) return false;
  if (looksLikePolly(p)) return true;
  throw new DevError(`Port ${port} is in use by something that does not answer like Polly's ${name} (HTTP ${p.status}). Free port ${port} or stop that server.`);
}

/** Lines of a part's output, for errors. */
export function tailBuffer(size = 20) {
  const lines: string[] = [];
  return {
    push(line: string) {
      lines.push(line);
      if (lines.length > size) lines.shift();
    },
    text: () => lastLines(lines.join("\n")),
  };
}

export async function startWeb(opts: { repoRoot: string; log: LogSink; timeoutMs?: number; port?: number }): Promise<PartStarted> {
  const port = opts.port ?? WEB_PORT;
  const url = `http://localhost:${port}`;
  const check = () => probe(`${url}/office.html`);
  if (await reuseIfRunning("web dev server", port, check, looksLikePollyWeb)) {
    return { child: null, url, notes: [`reused a Polly web dev server already on ${port} (not started by polly-dev, never stopped by it)`] };
  }
  if (!existsSync(join(opts.repoRoot, "web", "node_modules"))) throw new DevError("web/node_modules is missing: run `pnpm --dir web install` first.");
  const tail = tailBuffer();
  const child = spawnGroup("web", pnpmCommand(), ["--dir", join(opts.repoRoot, "web"), "dev", ...(port === WEB_PORT ? [] : ["--port", String(port), "--strictPort"])], {
    cwd: opts.repoRoot,
    env: { ...process.env, BROWSER: "none", FORCE_COLOR: "0" },
    onLine: (line) => {
      opts.log.add("web", line);
      tail.push(line);
    },
  });
  try {
    await waitFor(async () => (looksLikePollyWeb(await check()) ? true : null), {
      timeoutMs: opts.timeoutMs ?? 90_000,
      intervalMs: 500,
      timeoutMessage: `The web dev server did not answer /office.html on ${port} in time. Last lines:\n${tail.text()}`,
      stop: () => (child.exit ? `The web dev server exited (${child.exit.code ?? child.exit.signal}). Last lines:\n${tail.text()}` : null),
    });
  } catch (e) {
    await stopChild(child);
    throw new DevError((e as Error).message);
  }
  return { child, url, notes: [] };
}
