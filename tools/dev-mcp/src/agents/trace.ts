// Folds every agent's `/ws` events into one picture of the office for `office_trace`: who worked,
// when, on what, and who handed work to whom. Pure: no network, no timers.
//
// The backend sends no "from" on a message one agent passes to another (the Chief's
// give_studio_work, a team lead's mention, a hand_off all arrive as a user message on the other
// agent). So a hand-off is read from timing: a user message that polly-dev did not send, arriving
// while other agents are inside a tool step, is credited to the one whose tool step began last.
// The step's title says which tool it was. A message with `via` (voice, companion) says so.

import type { WsEvent } from "./turn.ts";

export type TraceAgent = { id: string; name: string; role?: string };

export type TraceTurn = {
  agentId: string;
  name: string;
  /** ms after the trace began. */
  startMs: number;
  endMs?: number;
  /** "idle", "stuck", "needs_you" while waiting, or "working" while it runs. */
  state: string;
  /** The message that started it, first 200 chars. */
  asked?: string;
  via?: string;
  /** Tool steps' titles, in order. */
  steps: string[];
  /** The reply's last 300 chars. */
  reply: string;
  error?: string;
};

export type Handoff = { from: string; fromName: string; to: string; toName: string; tool?: string; atMs: number; text: string; how: "timing" | "via" };

type Busy = { title: string; at: number };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export class OfficeTrace {
  readonly t0: number;
  private names = new Map<string, TraceAgent>();
  private open = new Map<string, TraceTurn>();
  readonly turns: TraceTurn[] = [];
  readonly handoffs: Handoff[] = [];
  readonly approvals: Array<{ id: string; agentId: string; title: string; kind: string; atMs: number; status: string }> = [];
  private states = new Map<string, string>();
  /** In-progress tool steps per agent (activity id -> title, start). */
  private tools = new Map<string, Map<string, Busy>>();
  /** Message ids polly-dev itself sent: not hand-offs. */
  private ours = new Set<string>();
  private replies = new Map<string, Map<string, string>>();
  /** Set when any turn started: the trace has something to wait for. */
  started = false;
  lastEventAt: number;

  constructor(agents: Array<TraceAgent & { state?: string }>, now = Date.now()) {
    this.t0 = now;
    this.lastEventAt = now;
    for (const a of agents) {
      this.names.set(a.id, a);
      if (a.state) this.states.set(a.id, a.state);
    }
  }

  sentByUs(messageId: string): void {
    this.ours.add(messageId);
  }

  private name(id: string): string {
    return this.names.get(id)?.name ?? id;
  }

  /** Agents working or waiting on the user right now. */
  busy(): string[] {
    return [...this.states.entries()].filter(([, s]) => s === "working" || s === "needs_you").map(([id]) => id);
  }

  pendingApprovals() {
    return this.approvals.filter((a) => a.status === "pending");
  }

  push(e: WsEvent, now = Date.now()): void {
    this.lastEventAt = now;
    const at = now - this.t0;
    if (e.type === "agent.created" || e.type === "agent.updated") {
      const a = e.agent as { id: string; name: string; role?: string; state: string; stateDetail?: string };
      this.names.set(a.id, { id: a.id, name: a.name, role: a.role });
      const was = this.states.get(a.id);
      this.states.set(a.id, a.state);
      const turn = this.open.get(a.id);
      if ((a.state === "working" || a.state === "needs_you") && !turn && was !== "working" && was !== "needs_you") {
        this.begin(a.id, at);
      } else if (turn) {
        turn.state = a.state;
        if (a.state === "idle" || a.state === "stuck" || a.state === "offline") {
          turn.endMs = at;
          if (a.state !== "idle" && a.stateDetail) turn.error = clip(a.stateDetail, 300);
          this.open.delete(a.id);
          this.tools.delete(a.id);
        }
      }
      return;
    }
    const agentId = typeof e.agentId === "string" ? e.agentId : null;
    if (e.type === "agent.message" && agentId) {
      const m = e.message as { id: string; role: string; text: string; via?: string } | undefined;
      if (!m) return;
      if (m.role === "user") {
        if (!this.replies.has(agentId)) this.replies.set(agentId, new Map());
        const turn = this.open.get(agentId) ?? this.begin(agentId, at);
        turn.asked ??= clip(m.text, 200);
        if (m.via) turn.via = m.via;
        if (!this.ours.has(m.id)) this.creditHandoff(agentId, m, at);
      } else {
        const turn = this.open.get(agentId);
        if (turn) {
          const r = this.replies.get(agentId) ?? new Map<string, string>();
          r.set(m.id, m.text);
          this.replies.set(agentId, r);
          turn.reply = clip([...r.values()].join("\n").slice(-300), 300);
        }
      }
      return;
    }
    if (e.type === "agent.activity" && agentId) {
      const a = e.activity as { id: string; kind: string; title?: string; status?: string };
      if (a.kind !== "tool" && a.kind !== "file" && a.kind !== "call") return;
      const turn = this.open.get(agentId);
      if (turn && a.title && !turn.steps.includes(a.title)) turn.steps.push(clip(a.title, 120));
      const mine = this.tools.get(agentId) ?? new Map<string, Busy>();
      const running = a.status === "running" || a.status === "pending" || a.status === "in_progress";
      if (running) mine.set(a.id, { title: a.title ?? a.kind, at });
      else mine.delete(a.id);
      this.tools.set(agentId, mine);
      return;
    }
    if (e.type === "approval.requested") {
      const ap = e.approval as { id: string; agentId: string; title: string; kind?: string };
      this.approvals.push({ id: ap.id, agentId: ap.agentId, title: clip(ap.title, 200), kind: ap.kind ?? "permission", atMs: at, status: "pending" });
      return;
    }
    if (e.type === "approval.resolved") {
      const id = String(e.id ?? e.approvalId ?? (e.approval as { id?: string } | undefined)?.id);
      const ap = this.approvals.find((a) => a.id === id);
      if (ap) ap.status = String(e.decision ?? "resolved");
    }
  }

  private begin(agentId: string, at: number): TraceTurn {
    this.started = true;
    const turn: TraceTurn = { agentId, name: this.name(agentId), startMs: at, state: "working", steps: [], reply: "" };
    this.open.set(agentId, turn);
    this.turns.push(turn);
    this.replies.set(agentId, new Map());
    return turn;
  }

  private creditHandoff(to: string, m: { text: string; via?: string }, at: number): void {
    const text = clip(m.text, 200);
    if (m.via) {
      this.handoffs.push({ from: m.via, fromName: m.via, to, toName: this.name(to), atMs: at, text, how: "via" });
      return;
    }
    let best: { agent: string; busy: Busy } | null = null;
    for (const [agent, steps] of this.tools) {
      if (agent === to) continue;
      for (const busy of steps.values()) if (!best || busy.at > best.busy.at) best = { agent, busy };
    }
    if (best) this.handoffs.push({ from: best.agent, fromName: this.name(best.agent), to, toName: this.name(to), tool: best.busy.title, atMs: at, text, how: "timing" });
    else this.handoffs.push({ from: "unknown", fromName: "unknown (no agent was in a tool step)", to, toName: this.name(to), atMs: at, text, how: "timing" });
  }

  /** Who handed work to whom, as an indented tree from `root`. */
  tree(root: string): string {
    const lines: string[] = [];
    const seen = new Set<string>();
    const walk = (id: string, depth: number) => {
      if (seen.has(id)) return;
      seen.add(id);
      const turns = this.turns.filter((t) => t.agentId === id);
      const last = turns.at(-1);
      const status = last ? (last.endMs !== undefined ? `${last.state} after ${((last.endMs - last.startMs) / 1000).toFixed(1)} s` : last.state) : "did not run";
      lines.push(`${"  ".repeat(depth)}${this.name(id)} (${status}${turns.length > 1 ? `, ${turns.length} turns` : ""})`);
      for (const h of this.handoffs.filter((x) => x.from === id)) {
        lines.push(`${"  ".repeat(depth + 1)}-> ${h.toName}${h.tool ? ` via "${h.tool}"` : ""}`);
        walk(h.to, depth + 2);
      }
    };
    walk(root, 0);
    for (const t of this.turns) if (!seen.has(t.agentId)) walk(t.agentId, 0);
    return lines.join("\n");
  }
}
