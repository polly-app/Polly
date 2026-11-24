// The conversation as the chat reads it (messages and steps in the order they happened), what
// it shows of finished work, and small formatting helpers. The blocks it lays out come from the
// AG-UI messages (agui.ts). Pure: no React, DOM or stores, so it runs in tests.

import type { Activity, ImageRef } from "../../agents/types";

export type ChatItem =
  | { kind: "message"; ts: number; message: { id: string; role: "user" | "agent"; text: string; streaming: boolean; ts: number; images?: ImageRef[] } }
  | { kind: "activity"; ts: number; activity: Activity };

/**
 * What the chat shows under a reply once it is done (the user's answer style). Live steps always
 * show, and so does a step that failed: it says why a message got no answer.
 */
export type ChatDisplay = { steps: boolean; thinking: boolean };
export const SHOW_ALL: ChatDisplay = { steps: true, thinking: true };

const live = (a: Activity) => a.status === "running" || a.status === "pending";

/** "8s", "1m 05s", "1h 02m". */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** The summary line of a run of steps. */
export function stepsLabel(b: { steps: readonly { activity: Activity }[]; running: boolean; failed: number }): string {
  const n = b.steps.length;
  const word = n === 1 ? "step" : "steps";
  if (b.running) {
    const now = [...b.steps].reverse().find((s) => live(s.activity));
    return now ? now.activity.title : `Working · ${n} ${word}`;
  }
  return b.failed ? `Worked through ${n} ${word} · ${b.failed} failed` : `Worked through ${n} ${word}`;
}

/** True when the last thing said is yours and nothing has come back. */
export function unanswered(list: readonly { kind: string }[]): boolean {
  const last = list[list.length - 1];
  return !!last && last.kind === "user";
}

/** A time as milliseconds: the backend sends seconds, the page's own items milliseconds. */
export const toMs = (ts: number): number => (ts > 1e12 ? ts : ts * 1000);

/** "14:05" for today, else "Mon 14:05". `ts` in seconds or milliseconds. */
export function clock(ts: number, now = Date.now()): string {
  const d = new Date(toMs(ts));
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
}
