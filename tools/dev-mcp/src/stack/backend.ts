// The backend part: `uv run --project backend polly-backend` on a random port with a fresh token
// (requirements 2.2, 2.5; `#tech` "Backend spawn" and "Ready line").

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { LogSink } from "../context.ts";
import { addSecret, DevError, lastLines } from "../run.ts";
import { fakesEnv, type FakesPlan } from "./fakes.ts";
import { probe } from "./probe.ts";
import { spawnGroup, stopChild, uvCommand, type Child } from "./spawn.ts";

const READY = /^POLLY_BACKEND_READY port=(\d+)\s*$/;

/** The port from the backend's ready line, or null for any other line. */
export function parseReadyLine(line: string): number | null {
  const m = READY.exec(line.trim());
  if (!m) return null;
  const port = Number(m[1]);
  return port > 0 && port < 65536 ? port : null;
}

/** The backend's env: ours on top of the parent's, fakes applied. Never reads `.env` or settings. */
export function backendEnv(
  base: NodeJS.ProcessEnv,
  opts: { token: string; dataDir: string; fakes: FakesPlan; acpTap?: string | null; scripts?: string | null },
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...fakesEnv(opts.fakes, base), POLLY_PORT: "0", POLLY_TOKEN: opts.token, POLLY_DATA_DIR: opts.dataDir, PYTHONUNBUFFERED: "1" };
  // Every harness process runs through the ACP tap (agents/acp_tap.py) into the run's acp folder.
  if (opts.acpTap) env.POLLY_ACP_TAP = opts.acpTap;
  else delete env.POLLY_ACP_TAP;
  // The practice agent plays `script:<name>` from here (agents/practice_script.py).
  if (opts.scripts) env.POLLY_PRACTICE_SCRIPTS = opts.scripts;
  return env;
}

export type BackendStarted = { child: Child; url: string; token: string; version: string | null };

export async function startBackend(opts: {
  repoRoot: string;
  dataDir: string;
  fakes: FakesPlan;
  log: LogSink;
  timeoutMs?: number;
  acpTap?: string | null;
  scripts?: string | null;
}): Promise<BackendStarted> {
  const token = randomUUID();
  addSecret(token);
  const tail: string[] = [];
  let onReady!: (port: number) => void;
  const ready = new Promise<number>((r) => (onReady = r));
  const child = spawnGroup("backend", uvCommand(), ["run", "--project", join(opts.repoRoot, "backend"), "polly-backend"], {
    cwd: opts.repoRoot,
    env: backendEnv(process.env, { token, dataDir: opts.dataDir, fakes: opts.fakes, acpTap: opts.acpTap, scripts: opts.scripts }),
    onLine: (line) => {
      opts.log.add("backend", line);
      tail.push(line);
      if (tail.length > 20) tail.shift();
      const port = parseReadyLine(line);
      if (port) onReady(port);
    },
  });
  try {
    return await whenReady(child, ready, tail, token, opts.timeoutMs ?? 180_000);
  } catch (e) {
    await stopChild(child);
    throw e;
  }
}

async function whenReady(child: Child, ready: Promise<number>, tail: string[], token: string, timeoutMs: number): Promise<BackendStarted> {
  let timer: NodeJS.Timeout | undefined;
  const port = await Promise.race([
    ready,
    child.exited.then(() => {
      throw new DevError(`The backend exited (${child.exit?.code ?? child.exit?.signal}) before its ready line. Last lines:\n${lastLines(tail.join("\n"))}`);
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new DevError(`No POLLY_BACKEND_READY line from the backend within ${timeoutMs / 1000} s. Last lines:\n${lastLines(tail.join("\n"))}`)),
        timeoutMs,
      );
    }),
  ]).finally(() => clearTimeout(timer));
  const url = `http://127.0.0.1:${port}`;
  const health = await probe(`${url}/health`, 3000);
  if (!health || health.status !== 200) throw new DevError(`The backend printed its ready line on port ${port} but /health did not answer 200.`);
  let version: string | null = null;
  try {
    version = (JSON.parse(health.body) as { version?: string }).version ?? null;
  } catch {
    // the version is only for the report
  }
  return { child, url, token, version };
}
