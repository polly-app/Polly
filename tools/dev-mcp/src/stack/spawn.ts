// Child processes in their own process groups (spec dev-mcp, design "Stack"). Every child polly-dev
// starts is in `children`; stopAll() and the exit hooks kill each whole group, so a `uv` or `pnpm`
// wrapper never leaves its python, vite or node server behind.

import { spawn, type ChildProcess } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";

export type Stream = "stdout" | "stderr";

export type Child = {
  name: string;
  pid: number;
  startedAt: Date;
  /** Null while running; the exit code (or the signal name) once it has exited. */
  exit: { code: number | null; signal: NodeJS.Signals | null } | null;
  /** Resolves when the process has exited. */
  exited: Promise<void>;
  proc: ChildProcess;
};

export type SpawnOptions = {
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** Each output line, as it arrives. */
  onLine?: (line: string, stream: Stream) => void;
};

const children = new Set<Child>();

/** The children still running. */
export const runningChildren = (): Child[] => [...children].filter((c) => !c.exit);

/** Starts `command` detached, in a new process group whose id is its pid. */
export function spawnGroup(name: string, command: string, args: string[], opts: SpawnOptions): Child {
  const proc = spawn(command, args, { cwd: opts.cwd, env: opts.env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  if (proc.pid === undefined) {
    proc.on("error", () => {});
    // spawn() reports ENOENT and the like asynchronously; it has no pid when it failed outright.
    throw new Error(`could not start ${name} (${command}): is it installed and on PATH?`);
  }
  let resolveExit!: () => void;
  const child: Child = { name, pid: proc.pid, startedAt: new Date(), exit: null, exited: new Promise((r) => (resolveExit = r)), proc };
  children.add(child);
  for (const stream of ["stdout", "stderr"] as const) {
    const rl = createInterface({ input: proc[stream]! });
    rl.on("line", (line) => opts.onLine?.(line, stream));
  }
  const done = (code: number | null, signal: NodeJS.Signals | null) => {
    if (child.exit) return;
    child.exit = { code, signal };
    children.delete(child);
    // The leader is gone, so the part is dead: take the rest of its group with it (no orphans).
    killGroup(child, "SIGTERM");
    resolveExit();
  };
  proc.on("exit", done);
  proc.on("error", (err) => {
    opts.onLine?.(`${name} failed to start: ${err.message}`, "stderr");
    done(null, null);
  });
  return child;
}

function killGroup(child: Child, signal: NodeJS.Signals): void {
  try {
    process.kill(-child.pid, signal);
  } catch {
    // ESRCH: the group is gone already.
  }
}

/** True while any process in the child's group is alive. */
export function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** SIGTERM to the whole group, then SIGKILL after `graceMs` if anything in it still lives. */
export async function stopChild(child: Child, graceMs = 4000): Promise<void> {
  killGroup(child, "SIGTERM");
  const deadline = Date.now() + graceMs;
  // Wait for the leader and the rest of the group (a wrapper may exit before its children).
  while (Date.now() < deadline && groupAlive(child.pid)) await new Promise((r) => setTimeout(r, 100));
  if (groupAlive(child.pid)) killGroup(child, "SIGKILL");
  await Promise.race([child.exited, new Promise((r) => setTimeout(r, 1000))]);
  children.delete(child);
}

/** Stops every child polly-dev started. */
export async function stopAll(): Promise<void> {
  await Promise.all([...children].map((c) => stopChild(c)));
}

let hooked = false;
/** Kill every group on exit, SIGINT, SIGTERM and SIGHUP (requirement 2.9). Safe to call twice. */
export function installExitHooks(onShutdown?: () => Promise<void>): void {
  if (hooked) return;
  hooked = true;
  // Last resort (a crash or process.exit()): no time to wait, so SIGKILL what is left.
  process.on("exit", () => {
    for (const c of children) killGroup(c, "SIGKILL");
  });
  let closing = false;
  const shutdown = async (code: number) => {
    if (closing) return;
    closing = true;
    try {
      await onShutdown?.();
      await stopAll();
    } finally {
      process.exit(code);
    }
  };
  process.on("SIGINT", () => void shutdown(130));
  process.on("SIGTERM", () => void shutdown(143));
  process.on("SIGHUP", () => void shutdown(129));
  exitHook = shutdown;
}

let exitHook: ((code: number) => Promise<void>) | null = null;
/** Stops everything and exits (used when the MCP client goes away). */
export const shutdownAndExit = (code = 0): Promise<void> => (exitHook ? exitHook(code) : stopAll().then(() => process.exit(code)));

/** The first executable named `name` on PATH, then in `extraDirs`; else the bare name. */
export function findCommand(name: string, extraDirs: string[] = [], path = process.env.PATH ?? ""): string {
  for (const dir of [...path.split(delimiter), ...extraDirs]) {
    if (!dir) continue;
    const full = join(dir, name);
    try {
      accessSync(full, constants.X_OK);
      return full;
    } catch {
      // not here
    }
  }
  return name;
}

const home = homedir();
export const pnpmCommand = () => findCommand("pnpm", [process.env.PNPM_HOME ?? "", join(home, "Library", "pnpm"), "/opt/homebrew/bin", "/usr/local/bin"]);
export const uvCommand = () => findCommand("uv", [join(home, ".local", "bin"), join(home, ".cargo", "bin"), "/opt/homebrew/bin", "/usr/local/bin"]);
