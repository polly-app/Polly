// Folds one agent's `/ws` events into one turn (spec dev-mcp, design "Agents"; requirement 8).
//
// The backend sends no "turn ended" event. A turn is read from the agent's state as the manager
// sets it (`agents/manager.py` `_turn`): `agent.updated` goes to "working" when the turn starts
// (from idle, stuck or offline; "needs_you" -> "working" is an approval answered) and back to
// "idle" (or "stuck" on a failure) when it ends. The user's own `agent.message` comes first, so
// folding starts at that message: anything a turn queued ahead of it does is left out.
// Pure: no network, no timers.

import { lastLines } from "../run.ts";

/** One `/ws` event as the backend sends it (a JSON object with a `type`). */
export type WsEvent = { type: string; [k: string]: unknown };

export type StepKind = "tool" | "thought" | "file" | "card" | "call";
export type Step = {
  id: string;
  kind: StepKind;
  title: string;
  status: string;
  /** What kind of tool (read, edit, execute...), when the harness says. */
  tool?: string;
  /** Lines added and removed by an edit, as the chat counts them. */
  added?: number;
  removed?: number;
  files?: string[];
  /** The step's text or command output, last 14 lines. */
  body?: string;
  /** True when `body` was cut to its last 14 lines. */
  clipped?: boolean;
  /** A `card` step: the card's type, and its question's options or answer. */
  card?: { type: string; askId?: string; options?: string[]; answer?: unknown };
};
export type PlanItem = { content: string; status: string };
export type TurnApproval = {
  id: string;
  kind: string;
  title: string;
  options: { id: string; label: string; kind: string }[];
  /** "pending", or the answer: "allow", "deny", "answer", "cancelled". */
  status: string;
};
export type Ended = "done" | "cancelled" | "timeout";
export type Turn = {
  agentId: string;
  messageId: string | null;
  reply: string;
  steps: Step[];
  plan: PlanItem[];
  approvals: TurnApproval[];
  /** Absent while the turn runs. */
  ended?: Ended;
  /** The agent's state at the end ("idle", or "stuck" with `error`). */
  state?: string;
  error?: string;
};

export const BODY_LINES = 14;
const BUSY = new Set(["working", "needs_you"]);

/** The agent an event is about, or null (the `hello` snapshot, `pong`). */
export function agentOf(e: WsEvent): string | null {
  if (typeof e.agentId === "string") return e.agentId;
  const rec = (e.agent ?? e.approval) as { id?: unknown; agentId?: unknown } | undefined;
  if (rec && typeof rec === "object") {
    if (typeof rec.agentId === "string") return rec.agentId;
    if (e.agent && typeof rec.id === "string") return rec.id;
  }
  return null;
}

// ---- Edit counts: a line LCS, as web/src/office/hub/chat/render/diff.ts counts "+12 −3". ----

const splitLines = (t: string): string[] => (t === "" ? [] : t.replace(/\n$/, "").split("\n"));
const MAX_CELLS = 4_000_000;

export function diffCounts(before: string | null, after: string): { added: number; removed: number } {
  const a = before === null ? [] : splitLines(before);
  const b = splitLines(after);
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length;
  let eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) {
    ea--;
    eb--;
  }
  const n = ea - s;
  const m = eb - s;
  // Too big to compare line by line: all new, as the chat shows it.
  if (n * m > MAX_CELLS) return { added: b.length, removed: a.length };
  let prev = new Uint32Array(m + 1);
  for (let i = n - 1; i >= 0; i--) {
    const row = new Uint32Array(m + 1);
    for (let j = m - 1; j >= 0; j--) row[j] = a[s + i] === b[s + j] ? prev[j + 1] + 1 : Math.max(prev[j], row[j + 1]);
    prev = row;
  }
  const common = prev[0];
  return { added: m - common, removed: n - common };
}

function clipBody(text: string): { body?: string; clipped?: boolean } {
  const t = text.trim();
  if (!t) return {};
  const lines = t.split("\n");
  return lines.length > BODY_LINES ? { body: lastLines(t, BODY_LINES), clipped: true } : { body: t };
}

type RawActivity = {
  id: string;
  kind: string;
  title?: string;
  status?: string;
  tool?: string;
  detail?: string;
  command?: string;
  output?: string;
  files?: string[];
  diffs?: { path: string; old?: string | null; new?: string }[];
  entries?: { content: string; status?: string }[];
  card?: { type?: string; askId?: string; options?: string[]; answer?: unknown } | null;
};

export function stepOf(a: RawActivity): Step {
  const step: Step = { id: a.id, kind: a.kind as StepKind, title: a.title ?? "", status: a.status ?? "running" };
  if (a.tool) step.tool = a.tool;
  if (a.files?.length) step.files = a.files;
  if (a.diffs?.length) {
    let added = 0;
    let removed = 0;
    for (const d of a.diffs) {
      const c = diffCounts(d.old ?? null, d.new ?? "");
      added += c.added;
      removed += c.removed;
    }
    Object.assign(step, { added, removed });
    if (!step.files) step.files = a.diffs.map((d) => d.path);
  } else if (a.command) {
    Object.assign(step, clipBody(`$ ${a.command}\n${a.output ?? ""}`));
  } else if (a.kind !== "card") {
    Object.assign(step, clipBody(a.output || a.detail || ""));
  }
  if (a.card) {
    const c = a.card;
    step.card = { type: c.type ?? "", ...(c.askId ? { askId: c.askId } : {}), ...(c.options ? { options: c.options } : {}), ...(c.answer !== undefined ? { answer: c.answer } : {}) };
  }
  return step;
}

type Phase = "before" | "queued" | "running" | "ended";

/**
 * Folds the events of one turn of `agentId`. Feed every `/ws` event with push(); call start()
 * once the message id is known (events pushed before are kept and replayed), or start(null) to
 * fold the turn after the next user message (an ask answered: the backend sends it itself).
 */
export class TurnFolder {
  private phase: Phase = "before";
  private early: WsEvent[] = [];
  private armed = false;
  private messageId: string | null = null;
  private state: string;
  private replies = new Map<string, string>();
  private steps = new Map<string, Step>();
  private plan: PlanItem[] = [];
  private approvals = new Map<string, TurnApproval>();
  private cancelAsked = false;
  private ended?: Ended;
  private endState?: string;
  private error?: string;

  constructor(
    readonly agentId: string,
    /** The agent's state when the message is sent, if known ("idle" when not). */
    initialState = "idle",
  ) {
    this.state = initialState;
  }

  start(messageId: string | null): void {
    this.armed = true;
    this.messageId = messageId;
    const early = this.early;
    this.early = [];
    for (const e of early) this.push(e);
  }

  /** agent_cancel was called: the turn's end counts as cancelled. */
  cancelled(): void {
    this.cancelAsked = true;
  }

  /** approval_answer answered `id`: no longer pending, before the backend's event says so. */
  answered(id: string, decision: string): void {
    const ap = this.approvals.get(id);
    if (ap && ap.status === "pending") ap.status = decision;
  }

  /** Feeds one event. Returns true when the turn has ended. */
  push(e: WsEvent): boolean {
    if (this.phase === "ended") return true;
    if (agentOf(e) !== this.agentId) return false;
    if (!this.armed) {
      this.early.push(e);
      return false;
    }
    if (e.type === "agent.cleared" || e.type === "agent.removed") return this.end(this.cancelAsked ? "cancelled" : "done", this.state);
    if (this.phase === "before") {
      if (e.type === "agent.updated") this.state = String((e.agent as { state?: string }).state ?? this.state);
      const m = e.message as { id?: string; role?: string } | undefined;
      if (e.type === "agent.message" && m?.role === "user" && (this.messageId === null || m.id === this.messageId)) {
        this.messageId = m.id ?? null;
        this.phase = "queued";
      }
      return false;
    }
    if (e.type === "agent.updated") {
      const rec = e.agent as { state?: string; stateDetail?: string };
      const next = String(rec.state ?? this.state);
      const was = this.state;
      this.state = next;
      if (this.phase === "queued") {
        if (next === "working" && !BUSY.has(was)) this.phase = "running";
        return false;
      }
      if (!BUSY.has(next)) {
        if (next === "stuck" && rec.stateDetail) this.error = rec.stateDetail;
        return this.end(this.cancelAsked ? "cancelled" : "done", next);
      }
      return false;
    }
    if (this.phase !== "running") return false;
    if (e.type === "agent.message") {
      const m = e.message as { id: string; role: string; text: string };
      if (m.role === "agent") this.replies.set(m.id, m.text);
    } else if (e.type === "agent.activity") {
      const a = e.activity as RawActivity;
      if (a.kind === "plan") this.plan = (a.entries ?? []).map((x) => ({ content: x.content, status: x.status ?? "pending" }));
      else this.steps.set(a.id, stepOf(a));
    } else if (e.type === "approval.requested") {
      const ap = e.approval as { id: string; kind?: string; title?: string; options?: TurnApproval["options"] };
      this.approvals.set(ap.id, {
        id: ap.id,
        kind: ap.kind ?? "permission",
        title: ap.title ?? "",
        options: (ap.options ?? []).map((o) => ({ id: o.id, label: o.label, kind: o.kind })),
        status: "pending",
      });
    } else if (e.type === "approval.resolved") {
      const id = String(e.id ?? e.approvalId);
      const ap = this.approvals.get(id);
      if (ap) ap.status = String(e.decision ?? "resolved");
    }
    return false;
  }

  private end(how: Ended, state: string): boolean {
    this.phase = "ended";
    this.ended = how;
    this.endState = state;
    return true;
  }

  get done(): boolean {
    return this.phase === "ended";
  }

  /** True while an approval this turn raised waits for an answer. */
  get waiting(): boolean {
    return [...this.approvals.values()].some((a) => a.status === "pending");
  }

  /** The turn so far; `timedOut` marks a turn still running when the wait gave up. */
  result(timedOut = false): Turn {
    const turn: Turn = {
      agentId: this.agentId,
      messageId: this.messageId,
      reply: [...this.replies.values()].map((t) => t.trim()).filter(Boolean).join("\n\n"),
      steps: [...this.steps.values()],
      plan: this.plan,
      approvals: [...this.approvals.values()],
    };
    if (this.ended) {
      turn.ended = this.ended;
      turn.state = this.endState;
      if (this.error) turn.error = this.error;
    } else if (timedOut) {
      turn.ended = "timeout";
      turn.state = this.state;
    }
    return turn;
  }
}
