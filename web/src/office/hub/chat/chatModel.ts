// What the agent chat draws, worked out from the conversation: blocks in the order things
// happened (your messages, the agent's replies, and runs of steps grouped together), the latest
// plan pulled out for the strip above the composer, and small formatting helpers. Pure: no React,
// DOM or stores, so it runs in tests.

import type { Activity } from "../../agents/types";
import { type ScheduleHeader, scheduleMessage } from "../../schedules/scheduleHeader";

export type ChatItem =
  | { kind: "message"; ts: number; message: { id: string; role: "user" | "agent"; text: string; streaming: boolean; ts: number } }
  | { kind: "activity"; ts: number; activity: Activity };

export type Block =
  /** `schedule`: sent by a schedule on its timing (then `text` is the message without its header). */
  | { kind: "user"; id: string; text: string; ts: number; schedule?: ScheduleHeader }
  | { kind: "reply"; id: string; text: string; streaming: boolean; ts: number }
  /** A run of steps between two messages. `running`: one of them is still going. */
  | { kind: "steps"; id: string; steps: Activity[]; running: boolean; failed: number };

export type PlanEntry = { text: string; state: "done" | "active" | "todo" };
export type Plan = { entries: PlanEntry[]; done: number };

const live = (a: Activity) => a.status === "running" || a.status === "pending";

/**
 * What the chat shows under a reply once it is done (the user's answer style). Live steps always
 * show, and so does a step that failed: it says why a message got no answer.
 */
export type ChatDisplay = { steps: boolean; thinking: boolean };
const SHOW_ALL: ChatDisplay = { steps: true, thinking: true };

/** Messages and steps as blocks. Plans are left out (see `latestPlan`); empty replies too. */
export function blocks(items: readonly ChatItem[], display: ChatDisplay = SHOW_ALL): Block[] {
  const out: Block[] = [];
  let run: Activity[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const running = run.some(live);
    const kept = running || display.steps ? run : run.filter((a) => a.status === "failed");
    if (kept.length > 0) out.push({ kind: "steps", id: `steps-${run[0].id}`, steps: kept, running, failed: kept.filter((a) => a.status === "failed").length });
    run = [];
  };
  for (const item of items) {
    if (item.kind === "activity") {
      const a = item.activity;
      if (a.kind === "plan") continue;
      if (a.kind === "thought" && !display.thinking && !live(a)) continue;
      run.push(a);
      continue;
    }
    const m = item.message;
    if (m.role === "agent" && !m.text.trim() && !m.streaming) continue;
    flush();
    if (m.role === "user") {
      const sent = scheduleMessage(m.text);
      out.push(sent ? { kind: "user", id: m.id, text: sent.text, ts: m.ts, schedule: sent.schedule } : { kind: "user", id: m.id, text: m.text, ts: m.ts });
    } else out.push({ kind: "reply", id: m.id, text: m.text, streaming: m.streaming, ts: m.ts });
  }
  flush();
  return out;
}

/** The newest plan, parsed from its "[x] / [~] / [ ]" lines; null when there is none. */
export function latestPlan(items: readonly ChatItem[]): Plan | null {
  let plan: Activity | null = null;
  for (const item of items) if (item.kind === "activity" && item.activity.kind === "plan") plan = item.activity;
  if (!plan) return null;
  const entries: PlanEntry[] = [];
  for (const line of plan.detail.split("\\n").join("\n").split("\n")) {
    const m = /^\s*\[( |x|~)\]\s*(.+)$/.exec(line);
    if (!m) continue;
    entries.push({ text: m[2].trim(), state: m[1] === "x" ? "done" : m[1] === "~" ? "active" : "todo" });
  }
  if (entries.length === 0) return null;
  return { entries, done: entries.filter((e) => e.state === "done").length };
}

/** "8s", "1m 05s", "1h 02m". */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** The summary line of a run of steps. */
export function stepsLabel(b: Extract<Block, { kind: "steps" }>): string {
  const n = b.steps.length;
  const word = n === 1 ? "step" : "steps";
  if (b.running) {
    const now = [...b.steps].reverse().find(live);
    return now ? now.title : `Working · ${n} ${word}`;
  }
  return b.failed ? `Worked through ${n} ${word} · ${b.failed} failed` : `Worked through ${n} ${word}`;
}

/** True when the last thing said is yours and nothing has come back. */
export function unanswered(list: readonly Block[]): boolean {
  const last = list[list.length - 1];
  return !!last && last.kind === "user";
}

/** "14:05" for today, else "Mon 14:05". */
export function clock(ts: number, now = Date.now()): string {
  const d = new Date(ts);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
}
