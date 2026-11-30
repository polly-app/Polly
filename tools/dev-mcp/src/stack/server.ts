// The server part: the multiplayer server's local runner, `pnpm --dir server dev` (in memory, the
// same paths as on AWS, server/src/local/dev.ts). Ready when it answers. Never deploys or touches
// AWS: no `cdk`, no `server-deploy`, no Parameter Store (requirement 11.2).

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { LogSink } from "../context.ts";
import { DevError } from "../run.ts";
import { probe, waitFor, type Probe } from "./probe.ts";
import { pnpmCommand, spawnGroup, stopChild } from "./spawn.ts";
import { reuseIfRunning, tailBuffer, type PartStarted } from "./web.ts";

export const SERVER_PORT = 8787;
export const SERVER_URL = `http://localhost:${SERVER_PORT}`;

// `/` serves web/dist, which may not be built, so the check is a server route instead:
// GET /api/offices answers 405 {"error":"method"} (server/src/http.ts).
const check = () => probe(`${SERVER_URL}/api/offices`);
export const looksLikePollyServer = (p: Probe | null): boolean => !!p && p.status === 405 && p.body.includes('"method"');

/** Notes from file existence only; never reads server/.dev.vars (requirement 11.3). */
export function serverNotes(repoRoot: string): string[] {
  const notes: string[] = [];
  notes.push(existsSync(join(repoRoot, "server", ".dev.vars")) ? "voice: server/.dev.vars exists, LiveKit tokens should work" : "no-voice: server/.dev.vars is missing, so LiveKit tokens fail (presence still works)");
  if (!existsSync(join(repoRoot, "web", "dist"))) notes.push("web/dist is missing: the server serves no office page itself; use the web part for pages");
  return notes;
}

export async function startServer(opts: { repoRoot: string; log: LogSink; timeoutMs?: number }): Promise<PartStarted> {
  const notes = serverNotes(opts.repoRoot);
  if (await reuseIfRunning("multiplayer server", SERVER_PORT, check, looksLikePollyServer)) {
    return { child: null, url: SERVER_URL, notes: [`reused a Polly server already on ${SERVER_PORT} (not started by polly-dev, never stopped by it)`, ...notes] };
  }
  if (!existsSync(join(opts.repoRoot, "server", "node_modules"))) throw new DevError("server/node_modules is missing: run `pnpm --dir server install` first.");
  const tail = tailBuffer();
  const child = spawnGroup("server", pnpmCommand(), ["--dir", join(opts.repoRoot, "server"), "dev"], {
    cwd: opts.repoRoot,
    env: { ...process.env, PORT: String(SERVER_PORT), FORCE_COLOR: "0", CI: "1" },
    onLine: (line) => {
      opts.log.add("server", line);
      tail.push(line);
    },
  });
  try {
    await waitFor(async () => (looksLikePollyServer(await check()) ? true : null), {
      timeoutMs: opts.timeoutMs ?? 90_000,
      intervalMs: 500,
      timeoutMessage: `The multiplayer server did not answer on ${SERVER_PORT} in time. Last lines:\n${tail.text()}`,
      stop: () => (child.exit ? `The multiplayer server exited (${child.exit.code ?? child.exit.signal}). Last lines:\n${tail.text()}` : null),
    });
  } catch (e) {
    await stopChild(child);
    throw new DevError((e as Error).message);
  }
  return { child, url: SERVER_URL, notes };
}
