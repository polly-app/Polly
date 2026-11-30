// The conversation with an agent as AG-UI messages, the shape CopilotKit draws from, and back to
// the blocks the chat lays out. Pure: no React, DOM or stores, so it runs in tests.
//
//   your message       -> a `user` message
//   the agent's reply  -> an `assistant` message (its images ride along in `IMAGES`)
//   a thought          -> a `reasoning` message
//   a tool step        -> an `assistant` message with one tool call, named by the step's kind
//                         (`acp_edit`, `acp_execute`, ...), its arguments the whole step, then a
//                         `tool` message with the result once the step is over
//   a card             -> the same, named `polly_ui_<type>` (a table, chart, choice or form)
//   a plan             -> an `activity` message of type PLAN
//
// Tool-call renderers registered with CopilotKit (render/registry.tsx) draw each step and card
// by that name.

import type { Message, ToolCall, ToolMessage } from "@ag-ui/core";
import type { Activity, CallLine, Card, FileRef, ImageRef, PlanItem } from "../../agents/types";
import { type ScheduleHeader, scheduleMessage } from "../../schedules/scheduleHeader";
import { teamChatMessage } from "../../teams/teamHeader";
import { type ChatDisplay, type ChatItem, SHOW_ALL } from "./chatModel";

/** The tool name a step's call carries: a card's by its type, any other step's by its kind. */
export function toolName(a: Activity): string {
  if (a.kind === "card" && a.card) return `polly_ui_${a.card.type}`;
  if (a.kind === "thought") return "acp_think";
  return `acp_${a.tool || "other"}`;
}

export const isCardTool = (name: string): boolean => name.startsWith("polly_ui_");

/** The harness's own step for a `polly-ui` tool call ("polly-ui: ui_table", "mcp__polly-ui__ui_table"). */
const isUiCall = (a: Activity): boolean => a.kind === "tool" && /polly[-_]ui\b/.test(a.title);

/** A reply's images, by message id: AG-UI's assistant message has no place for them. */
export type Images = Record<string, ImageRef[]>;

/** Your messages' attached files, by message id: AG-UI's user message has no place for them. */
export type Files = Record<string, FileRef[]>;

/** How your messages came in when not typed, by message id: the voice passed it on
 * (`via: "voice"`), or Polly in the notch handed it over with screenshots (`via: "companion"`). */
export type Said = Record<string, "voice" | "companion">;

export type AgUi = { messages: Message[]; images: Images; files: Files; said: Said };

/** A voice call's start or end entry, as an AG-UI activity message's content. */
export type CallContent = { which: "started" | "ended"; minutes: number | null; lines: CallLine[] };

const over = (a: Activity) => a.status === "done" || a.status === "failed";

/** The conversation, oldest first, as AG-UI messages. Files are left out (the folder shows them). */
export function toAgUi(items: readonly ChatItem[]): AgUi {
  const messages: Message[] = [];
  const images: Images = {};
  const files: Files = {};
  const said: Said = {};
  for (const item of items) {
    if (item.kind === "message") {
      const m = item.message;
      if (m.role === "user") {
        messages.push({ id: m.id, role: "user", content: m.text });
        if (m.files?.length) files[m.id] = m.files;
        if (m.via === "voice" || m.via === "companion") said[m.id] = m.via;
      }
      else {
        messages.push({ id: m.id, role: "assistant", content: m.text });
        if (m.images?.length) images[m.id] = m.images;
      }
      continue;
    }
    const a = item.activity;
    if (a.kind === "file") continue;
    if (a.kind === "call") {
      const content: CallContent = { which: a.title === "ended" ? "ended" : "started", minutes: a.minutes ?? null, lines: a.lines ?? [] };
      messages.push({ id: a.id, role: "activity", activityType: "CALL", content });
      continue;
    }
    if (a.kind === "plan") {
      messages.push({ id: a.id, role: "activity", activityType: "PLAN", content: { entries: planOf(a), status: a.status } });
      continue;
    }
    if (a.kind === "thought") {
      messages.push({ id: a.id, role: "reasoning", content: a.detail });
      continue;
    }
    const call: ToolCall = { id: a.id, type: "function", function: { name: toolName(a), arguments: JSON.stringify(a) } };
    messages.push({ id: `call-${a.id}`, role: "assistant", toolCalls: [call] });
    if (over(a)) {
      const result: ToolMessage = { id: `result-${a.id}`, role: "tool", toolCallId: a.id, content: a.output || a.detail, ...(a.status === "failed" ? { error: a.detail || "Failed" } : {}) };
      messages.push(result);
    }
  }
  return { messages, images, files, said };
}

/** A plan's entries: ACP's own when the backend sends them, else read from its "[x]" lines. */
export function planOf(a: Activity): PlanItem[] {
  if (a.entries?.length) return a.entries;
  const out: PlanItem[] = [];
  for (const line of a.detail.split("\\n").join("\n").split("\n")) {
    const m = /^\s*\[( |x|~)\]\s*(.+)$/.exec(line);
    if (m) out.push({ content: m[2].trim(), status: m[1] === "x" ? "completed" : m[1] === "~" ? "in_progress" : "pending", priority: "medium" });
  }
  return out;
}

// --- Back to what the chat lays out ------------------------------------------------------------

/** One step as the chat lays it out: the tool call (for its renderer) and the step it came from. */
export type Step = { call: ToolCall; result?: ToolMessage; activity: Activity };

export type ChatBlock =
  /** `schedule`: sent by a schedule on its timing (then `text` is the message without its header).
   *  `team`: what was new in a team's chat when the agent was tagged there (teams/teamHeader.ts). */
  | { kind: "user"; id: string; text: string; ts: number; schedule?: ScheduleHeader; team?: string; files?: FileRef[]; said?: "voice" | "companion" }
  /** A voice call's start or end: a divider, the end one with the call's lines folded under it. */
  | { kind: "call"; id: string; ts: number; which: "started" | "ended"; minutes: number | null; lines: CallLine[] }
  | { kind: "reply"; id: string; text: string; streaming: boolean; ts: number; images: ImageRef[] }
  /** A run of steps between two messages. `running`: one of them is still going. */
  | { kind: "steps"; id: string; steps: Step[]; running: boolean; failed: number }
  /** A card the agent put in the chat: drawn on its own, not folded with the steps. */
  | { kind: "card"; id: string; step: Step };

export type Plan = { entries: PlanItem[]; done: number };

const live = (a: Activity) => a.status === "running" || a.status === "pending";

/** The step a tool call carries (its arguments are the whole step), or null when unreadable. */
export function stepOf(call: ToolCall): Activity | null {
  try {
    const a = JSON.parse(call.function.arguments) as Activity;
    return a && typeof a.id === "string" ? a : null;
  } catch {
    return null;
  }
}

/**
 * The AG-UI messages as the chat's blocks, in order. `ts` and `streaming` come from the
 * conversation (`meta`), which AG-UI messages do not carry. Plans are left out (`latestPlan`).
 */
export function chatBlocks(messages: readonly Message[], images: Images, meta: ReadonlyMap<string, { ts: number; streaming: boolean }>, display: ChatDisplay, files: Files = {}, said: Said = {}): ChatBlock[] {
  const out: ChatBlock[] = [];
  const results = new Map<string, ToolMessage>();
  for (const m of messages) if (m.role === "tool") results.set(m.toolCallId, m);
  let run: Step[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const running = run.some((s) => live(s.activity));
    const kept = running || display.steps ? run : run.filter((s) => s.activity.status === "failed");
    if (kept.length > 0) out.push({ kind: "steps", id: `steps-${run[0].activity.id}`, steps: kept, running, failed: kept.filter((s) => s.activity.status === "failed").length });
    run = [];
  };
  for (const m of messages) {
    if (m.role === "activity" && m.activityType === "CALL") {
      flush();
      const c = m.content as CallContent;
      out.push({ kind: "call", id: m.id, ts: meta.get(m.id)?.ts ?? 0, which: c.which, minutes: c.minutes ?? null, lines: c.lines ?? [] });
      continue;
    }
    if (m.role === "reasoning") {
      const a: Activity = thoughtStep(m.id, m.content, meta.get(m.id));
      if (!display.thinking && !live(a)) continue;
      run.push({ call: { id: m.id, type: "function", function: { name: "acp_think", arguments: JSON.stringify(a) } }, activity: a });
      continue;
    }
    if (m.role === "assistant" && m.toolCalls?.length) {
      for (const call of m.toolCalls) {
        const activity = stepOf(call);
        // The `polly-ui` call itself: its card shows what it did (a failed one stays, it says why).
        if (!activity || (isUiCall(activity) && activity.status !== "failed")) continue;
        const step: Step = { call, result: results.get(call.id), activity };
        if (isCardTool(call.function.name)) {
          flush();
          out.push({ kind: "card", id: activity.id, step });
        } else run.push(step);
      }
      continue;
    }
    if (m.role === "user") {
      flush();
      const text = typeof m.content === "string" ? m.content : "";
      const ts = meta.get(m.id)?.ts ?? 0;
      const sent = scheduleMessage(text);
      const fromTeam = sent ? null : teamChatMessage(text);
      out.push(
        sent
          ? { kind: "user", id: m.id, text: sent.text, ts, schedule: sent.schedule }
          : fromTeam
            ? { kind: "user", id: m.id, text: fromTeam.text, ts, team: fromTeam.team }
            : { kind: "user", id: m.id, text, ts, ...(files[m.id]?.length ? { files: files[m.id] } : {}), ...(said[m.id] ? { said: said[m.id] } : {}) },
      );
      continue;
    }
    if (m.role === "assistant") {
      const info = meta.get(m.id);
      const text = m.content ?? "";
      const shown = images[m.id] ?? [];
      if (!text.trim() && !info?.streaming && shown.length === 0) continue;
      flush();
      out.push({ kind: "reply", id: m.id, text, streaming: info?.streaming ?? false, ts: info?.ts ?? 0, images: shown });
    }
  }
  flush();
  return out;
}

/** A thought's step: AG-UI's reasoning message keeps only its words. */
function thoughtStep(id: string, text: string, info?: { ts: number; streaming: boolean }): Activity {
  return { id, kind: "thought", title: "Thinking", status: info?.streaming ? "running" : "done", detail: text, files: [], ts: info?.ts ?? 0 };
}

/** What AG-UI messages do not carry: when each item happened and whether it is still going. */
export function metaOf(items: readonly ChatItem[]): Map<string, { ts: number; streaming: boolean }> {
  const out = new Map<string, { ts: number; streaming: boolean }>();
  for (const it of items) {
    if (it.kind === "message") out.set(it.message.id, { ts: it.message.ts, streaming: it.message.streaming });
    else out.set(it.activity.id, { ts: it.activity.ts, streaming: live(it.activity) });
  }
  return out;
}

/** The newest plan, or null when there is none (or it has no entries). */
export function latestPlan(messages: readonly Message[]): Plan | null {
  let entries: PlanItem[] | null = null;
  for (const m of messages) if (m.role === "activity" && m.activityType === "PLAN") entries = (m.content.entries as PlanItem[]) ?? [];
  if (!entries || entries.length === 0) return null;
  return { entries, done: entries.filter((e) => e.status === "completed").length };
}

/** An ask card still waiting for the user: its choice or form, when `askId` is pending. */
export function waitingCard(card: Card | null | undefined, pending: ReadonlySet<string>): boolean {
  return !!card && (card.type === "choice" || card.type === "form") && !!card.askId && card.answer === null && pending.has(card.askId);
}

/** The chat's blocks straight from the conversation (the demo, tests): through AG-UI and back. */
export function blocks(items: readonly ChatItem[], display: ChatDisplay = SHOW_ALL): ChatBlock[] {
  const { messages, images, files, said } = toAgUi(items);
  return chatBlocks(messages, images, metaOf(items), display, files, said);
}
