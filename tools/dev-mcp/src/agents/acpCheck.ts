// `harness_check`: the same short ACP script against each harness, straight from polly-dev (no
// backend in between), so their differences show side by side: initialize (protocol, agent info,
// capabilities, sign-in methods), session/new (modes, models and other options), and, only when
// asked, a prompt and a cancel. Starting a harness and opening a session make no model call; a
// prompt does, on the harness's own account, so it is off unless `prompt` is set.

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DevError, errorWords } from "../run.ts";

export type HarnessInfo = { id: string; name: string; command: string[]; requires: string; installed: boolean };

/** The backend's harness catalog (harnesses.py), with the practice agent listed, and its PATH. */
export function harnessCatalog(repoRoot: string): { harnesses: HarnessInfo[]; path: string } {
  const code = [
    "import json, shutil",
    "from polly_backend import harnesses as h",
    "p = h.search_path()",
    "print(json.dumps({'path': p, 'harnesses': [{'id': x.id, 'name': x.name, 'command': x.command, 'requires': x.requires, 'installed': shutil.which(x.requires, path=p) is not None} for x in h.HARNESSES]}))",
  ].join("\n");
  const r = spawnSync("uv", ["run", "--project", join(repoRoot, "backend"), "python", "-c", code], {
    cwd: repoRoot,
    env: { ...process.env, POLLY_PRACTICE_HARNESS: "1" },
    encoding: "utf8",
    timeout: 60_000,
  });
  if (r.status !== 0) throw new DevError(`Could not read the harness catalog: ${(r.stderr || r.error?.message || "").split("\n").slice(-3).join(" ")}`);
  const line = r.stdout.trim().split("\n").at(-1) ?? "{}";
  return JSON.parse(line) as { harnesses: HarnessInfo[]; path: string };
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

/** A bare ACP client over one child's stdio: newline JSON-RPC, answers the agent's own requests. */
class AcpClient {
  private next = 1;
  private pending = new Map<number, Pending>();
  private buf = "";
  readonly updates: Array<Record<string, unknown>> = [];
  readonly stderr: string[] = [];
  readonly asked: string[] = [];
  exited: number | null = null;

  constructor(private child: ReturnType<typeof spawn>) {
    child.stdout!.setEncoding("utf8");
    child.stdout!.on("data", (d: string) => this.read(d));
    child.stderr!.setEncoding("utf8");
    child.stderr!.on("data", (d: string) => {
      this.stderr.push(...d.split("\n").filter(Boolean));
      if (this.stderr.length > 40) this.stderr.splice(0, this.stderr.length - 40);
    });
    child.on("exit", (code, signal) => {
      this.exited = code ?? (signal ? 128 : -1);
      for (const p of this.pending.values()) p.reject(new Error(`the harness exited (${code ?? signal})`));
      this.pending.clear();
    });
  }

  private read(d: string) {
    this.buf += d;
    let i: number;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(line);
      } catch {
        continue;
      }
      if (m.method && m.id !== undefined) this.answer(m);
      else if (m.method === "session/update") this.updates.push(((m.params as Record<string, unknown>)?.update ?? {}) as Record<string, unknown>);
      else if (typeof m.id === "number") {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) p?.reject(new Error(JSON.stringify(m.error).slice(0, 400)));
        else p?.resolve(m.result);
      }
    }
  }

  /** The agent asks something: permissions are cancelled (nothing runs), anything else is refused. */
  private answer(m: Record<string, unknown>) {
    const method = String(m.method);
    if (method === "session/request_permission") {
      this.asked.push(String(((m.params as Record<string, unknown>)?.toolCall as { title?: string })?.title ?? "?"));
      this.send({ jsonrpc: "2.0", id: m.id, result: { outcome: { outcome: "cancelled" } } });
    } else this.send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `polly-dev's check does not offer ${method}` } });
  }

  private send(m: unknown) {
    this.child.stdin!.write(`${JSON.stringify(m)}\n`);
  }

  request(method: string, params: unknown, timeoutMs: number): Promise<Record<string, unknown>> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} got no answer in ${timeoutMs / 1000} s`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve((v ?? {}) as Record<string, unknown>)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: unknown) {
    this.send({ jsonrpc: "2.0", method, params });
  }
}

export type CheckResult = {
  harness: string;
  ok: boolean;
  installed: boolean;
  initializeMs?: number;
  sessionMs?: number;
  protocolVersion?: unknown;
  agent?: unknown;
  capabilities?: unknown;
  authMethods?: string[];
  modes?: string[];
  options?: Array<{ id: string; name?: string; category?: string; values: number; current?: unknown }>;
  prompt?: { stopReason?: string; ms: number; reply: string; updates: Record<string, number>; asked: string[] };
  cancel?: { stopReason?: string; ms: number };
  error?: string;
  stderr?: string[];
};

const count = (updates: Array<Record<string, unknown>>) =>
  updates.reduce<Record<string, number>>((acc, u) => ((acc[String(u.sessionUpdate)] = (acc[String(u.sessionUpdate)] ?? 0) + 1), acc), {});

/** Runs the check on one harness; never throws (the error is in the result). */
export async function checkHarness(
  h: HarnessInfo,
  opts: { path: string; prompt: boolean; promptText: string; cancelText: string; timeoutMs: number },
): Promise<CheckResult> {
  if (!h.installed) return { harness: h.id, ok: false, installed: false, error: `${h.requires} is not on the PATH` };
  const cwd = mkdtempSync(join(tmpdir(), `polly-check-${h.id}-`));
  const child = spawn(h.command[0], h.command.slice(1), { cwd, env: { ...process.env, PATH: opts.path }, stdio: ["pipe", "pipe", "pipe"] });
  const c = new AcpClient(child);
  const res: CheckResult = { harness: h.id, ok: false, installed: true };
  try {
    let t = Date.now();
    const init = await c.request("initialize", { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "polly-dev", version: "1" } }, opts.timeoutMs);
    res.initializeMs = Date.now() - t;
    res.protocolVersion = init.protocolVersion;
    res.agent = init.agentInfo;
    res.capabilities = init.agentCapabilities;
    res.authMethods = ((init.authMethods as Array<{ id: string }>) ?? []).map((a) => a.id);
    t = Date.now();
    const session = await c.request("session/new", { cwd, mcpServers: [] }, opts.timeoutMs);
    res.sessionMs = Date.now() - t;
    const modes = session.modes as { availableModes?: Array<{ id: string }> } | undefined;
    res.modes = (modes?.availableModes ?? []).map((m) => m.id);
    const config = (session.configOptions as Array<Record<string, unknown>> | undefined) ?? [];
    const models = session.models as { availableModels?: unknown[]; currentModelId?: string } | undefined;
    res.options = [
      ...config.map((o) => ({ id: String(o.id), name: o.name as string | undefined, category: o.category as string | undefined, values: ((o.options as unknown[]) ?? []).length, current: o.currentValue })),
      ...(models?.availableModels ? [{ id: "models (unstable)", values: models.availableModels.length, current: models.currentModelId }] : []),
    ];
    const sessionId = session.sessionId as string;
    if (opts.prompt) {
      t = Date.now();
      const before = c.updates.length;
      const r = await c.request("session/prompt", { sessionId, prompt: [{ type: "text", text: opts.promptText }] }, opts.timeoutMs);
      const ups = c.updates.slice(before);
      const reply = ups.filter((u) => u.sessionUpdate === "agent_message_chunk").map((u) => (u.content as { text?: string })?.text ?? "").join("");
      res.prompt = { stopReason: r.stopReason as string, ms: Date.now() - t, reply: reply.slice(0, 300), updates: count(ups), asked: [...c.asked] };
      t = Date.now();
      const slow = c.request("session/prompt", { sessionId, prompt: [{ type: "text", text: opts.cancelText }] }, opts.timeoutMs);
      await new Promise((r2) => setTimeout(r2, 1500));
      c.notify("session/cancel", { sessionId });
      const s = await slow;
      res.cancel = { stopReason: s.stopReason as string, ms: Date.now() - t };
    }
    res.ok = !res.cancel || res.cancel.stopReason === "cancelled";
    if (res.cancel && res.cancel.stopReason !== "cancelled") res.error = `cancel ended the turn with "${res.cancel.stopReason}", not "cancelled"`;
  } catch (e) {
    res.error = errorWords(e);
    res.stderr = c.stderr.slice(-8);
  } finally {
    child.kill("SIGTERM");
    setTimeout(() => c.exited === null && child.kill("SIGKILL"), 2000).unref();
    rmSync(cwd, { recursive: true, force: true });
  }
  return res;
}

/** The differences worth reading, as a table: one row per harness. */
export function checkTable(results: CheckResult[]): string {
  const rows = [["harness", "ok", "init ms", "session ms", "image", "loadSession", "auth", "modes", "options", "cancel"]];
  for (const r of results) {
    const caps = (r.capabilities ?? {}) as { loadSession?: boolean; promptCapabilities?: { image?: boolean } };
    rows.push([
      r.harness,
      r.ok ? "yes" : `no${r.error ? `: ${r.error.slice(0, 40)}` : ""}`,
      String(r.initializeMs ?? "-"),
      String(r.sessionMs ?? "-"),
      caps.promptCapabilities?.image ? "yes" : "no",
      caps.loadSession ? "yes" : "no",
      (r.authMethods ?? []).join(" ") || "-",
      (r.modes ?? []).join(" ") || "-",
      (r.options ?? []).map((o) => `${o.category ?? o.id}(${o.values})`).join(" ") || "-",
      r.cancel ? `${r.cancel.stopReason} ${r.cancel.ms}ms` : "-",
    ]);
  }
  for (const r of rows) for (let i = 0; i < r.length; i++) if (r[i].length > 36) r[i] = `${r[i].slice(0, 35)}…`;
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((r) => r.map((c, i) => c.padEnd(widths[i])).join("  ")).join("\n");
}
