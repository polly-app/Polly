// The ACP tap's files (backend agents/acp_tap.py, one per harness process, under the run's acp
// folder): reading them for `acp_log`, finding an agent's harness process for `agent_kill`, and
// turning a recorded turn into a practice script for `acp_replay_make`. Pure apart from file reads.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export type TapLine = { t: number; dir: "start" | "in" | "out" | "err" | "exit"; msg: Record<string, unknown> };
export type TapFile = { path: string; agentId: string; harness: string; pid: number | null; child: number | null; startedAt: number; exited: number | null; lines: number };

export function readTap(path: string): TapLine[] {
  const out: TapLine[] = [];
  for (const raw of readFileSync(path, "utf8").split("\n")) {
    if (!raw.trim()) continue;
    try {
      out.push(JSON.parse(raw) as TapLine);
    } catch {
      // A line cut by a crash: skip it.
    }
  }
  return out;
}

/** Every tap file in `dir`, newest first. */
export function tapFiles(dir: string): TapFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => {
      const path = join(dir, f);
      const lines = readTap(path);
      const start = lines.find((l) => l.dir === "start")?.msg ?? {};
      const exit = lines.find((l) => l.dir === "exit");
      return {
        path,
        agentId: String(start.agentId ?? ""),
        harness: String(start.harness ?? ""),
        pid: typeof start.pid === "number" ? start.pid : null,
        child: typeof start.child === "number" ? start.child : null,
        startedAt: lines[0]?.t ?? statSync(path).mtimeMs / 1000,
        exited: exit ? Number((exit.msg as { code?: number }).code ?? 0) : null,
        lines: lines.length,
      };
    })
    .sort((a, b) => b.startedAt - a.startedAt);
}

const short = (s: unknown, n = 160): string => {
  const t = typeof s === "string" ? s : JSON.stringify(s) ?? "";
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

/** One JSON-RPC line in a few words: method or result, and the part worth reading. */
export function summarize(line: TapLine): { t: string; dir: string; what: string; detail?: string } {
  const t = new Date(line.t * 1000).toISOString().slice(11, 23);
  const m = line.msg;
  if (line.dir === "start") return { t, dir: "start", what: `harness ${m.harness} pid ${m.child}`, detail: short(m.command) };
  if (line.dir === "exit") return { t, dir: "exit", what: `exited ${m.code}` };
  if (line.dir === "err") return { t, dir: "err", what: "stderr", detail: short(m.raw, 300) };
  if ("raw" in m) return { t, dir: line.dir, what: "not JSON", detail: short(m.raw) };
  const method = typeof m.method === "string" ? m.method : null;
  const id = m.id !== undefined ? ` #${m.id}` : "";
  if (method === "session/update") {
    const u = ((m.params as Record<string, unknown>)?.update ?? {}) as Record<string, unknown>;
    const kind = String(u.sessionUpdate ?? "?");
    const content = u.content as { text?: string } | undefined;
    const detail = content?.text ?? (u.title as string | undefined) ?? (u.status as string | undefined) ?? (kind === "plan" ? short(u.entries) : undefined);
    return { t, dir: line.dir, what: `session/update ${kind}`, ...(detail ? { detail: short(detail) } : {}) };
  }
  if (method) return { t, dir: line.dir, what: `${method}${id}`, detail: short(m.params, 240) };
  if ("error" in m) return { t, dir: line.dir, what: `error${id}`, detail: short(m.error, 300) };
  return { t, dir: line.dir, what: `result${id}`, detail: short(m.result, 240) };
}

type Step = Record<string, unknown>;

/**
 * The practice-script steps (backend agents/practice_script.py) that replay one recorded turn:
 * the `turn`-th `session/prompt` (from 1; negative counts from the end, -1 the last), its
 * streamed text and thoughts, its plan, tool steps with their diffs and output, its permission
 * asks, and how it stopped. MCP calls are kept as tool steps (a replay does not call the tools).
 */
export function replaySteps(lines: TapLine[], turn = -1): { steps: Step[]; prompt: string; stopReason: string } {
  const prompts = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.dir === "in" && l.msg.method === "session/prompt");
  if (!prompts.length) throw new Error("The tap has no session/prompt.");
  const idx = turn < 0 ? prompts.length + turn : turn - 1;
  const p = prompts[idx];
  if (!p) throw new Error(`No turn ${turn}: the tap has ${prompts.length}.`);
  const end = prompts[idx + 1]?.i ?? lines.length;
  const promptId = p.l.msg.id;
  const promptText = ((p.l.msg.params as { prompt?: Array<{ text?: string }> })?.prompt ?? []).map((b) => b.text ?? "").join(" ");
  const steps: Step[] = [];
  const tools = new Map<string, { title: string; kind: string; status: string; diff?: Step; output: string }>();
  // A tool call that asked permission replays as the permission step (which shows its own tool
  // call); its later updates are left out, or the replay would show it twice.
  const asked = new Map<string, Step>();
  let say = "";
  let think = "";
  let stopReason = "end_turn";
  const flush = () => {
    if (think) steps.push({ think }), (think = "");
    if (say) steps.push({ say: say.trim() }), (say = "");
  };
  const toolStep = (id: string) => {
    const t = tools.get(id);
    if (!t) return;
    tools.delete(id);
    steps.push({ tool: { title: t.title, kind: t.kind, status: t.status === "failed" ? "failed" : "completed", ...(t.diff ? { diff: t.diff } : {}), ...(t.output ? { output: t.output.slice(0, 4000) } : {}) } });
  };
  for (const { msg, dir } of lines.slice(p.i + 1, end)) {
    if (dir === "out" && msg.method === "session/update") {
      const u = ((msg.params as Record<string, unknown>).update ?? {}) as Record<string, unknown>;
      const kind = u.sessionUpdate;
      const text = (u.content as { text?: string } | undefined)?.text ?? "";
      if (kind === "agent_message_chunk") {
        if (think) flush();
        say += text;
      } else if (kind === "agent_thought_chunk") {
        if (say) flush();
        think += text;
      } else if (kind === "plan") {
        flush();
        steps.push({ plan: ((u.entries as Array<{ content: string; status: string }>) ?? []).map((e) => ({ content: e.content, status: e.status })) });
      } else if (kind === "tool_call" || kind === "tool_call_update") {
        flush();
        const id = String(u.toolCallId);
        const ask = asked.get(id);
        if (ask) {
          // Its result goes on the permission step, shown once it is allowed.
          for (const c of (u.content as Array<Record<string, unknown>> | undefined) ?? []) {
            if (c.type === "diff") ask.diff = { path: c.path, old: c.oldText ?? null, new: c.newText ?? "" };
            else if (c.type === "content") ask.output = `${(ask.output as string | undefined) ?? ""}${(c.content as { text?: string })?.text ?? ""}\n`;
          }
          continue;
        }
        const t = tools.get(id) ?? { title: String(u.title ?? "A step"), kind: String(u.kind ?? "other"), status: "in_progress", output: "" };
        if (u.title) t.title = String(u.title);
        if (u.kind) t.kind = String(u.kind);
        if (u.status) t.status = String(u.status);
        for (const c of (u.content as Array<Record<string, unknown>> | undefined) ?? []) {
          if (c.type === "diff") t.diff = { path: c.path, old: c.oldText ?? null, new: c.newText ?? "" };
          else if (c.type === "content") t.output += ((c.content as { text?: string })?.text ?? "") + "\n";
        }
        tools.set(id, t);
        if (t.status === "completed" || t.status === "failed") toolStep(id);
      }
    } else if (dir === "out" && msg.method === "session/request_permission") {
      flush();
      const params = msg.params as { toolCall?: { title?: string; toolCallId?: string }; options?: Array<{ optionId: string; name: string; kind: string }> };
      const permission: Step = { title: params.toolCall?.title ?? "Permission", options: (params.options ?? []).map((o) => ({ id: o.optionId, name: o.name, kind: o.kind })), onDeny: "stop" };
      if (params.toolCall?.toolCallId) {
        tools.delete(params.toolCall.toolCallId);
        asked.set(params.toolCall.toolCallId, permission);
      }
      steps.push({ permission });
    } else if (dir === "out" && msg.id === promptId && !msg.method) {
      if ("error" in msg) {
        flush();
        steps.push({ fail: short((msg.error as { message?: string })?.message ?? msg.error, 300) });
        stopReason = "error";
      } else stopReason = String((msg.result as { stopReason?: string })?.stopReason ?? "end_turn");
    } else if (dir === "exit") {
      flush();
      // A signal shows as a negative code; the replay just needs the process to die.
      const code = Number((msg as { code?: number }).code ?? 1);
      steps.push({ crash: code >= 1 && code <= 255 ? code : 1 });
      stopReason = "crash";
    }
  }
  flush();
  for (const id of [...tools.keys()]) toolStep(id);
  if (stopReason !== "end_turn" && stopReason !== "error" && stopReason !== "crash" && stopReason !== "cancelled") steps.push({ stop: stopReason });
  return { steps, prompt: promptText.slice(-500), stopReason };
}
