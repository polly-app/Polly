// The conversation as the chat reads it (messages and steps in the order they happened), what
// it shows of finished work, and small formatting helpers. The blocks it lays out come from the
// AG-UI messages (agui.ts). Pure: no React, DOM or stores, so it runs in tests.

import type { Activity, FileRef, ImageRef } from "../../agents/types";

export type ChatItem =
  | { kind: "message"; ts: number; message: { id: string; role: "user" | "agent"; text: string; streaming: boolean; ts: number; images?: ImageRef[]; files?: FileRef[]; via?: string } }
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

// --- A turn's progress, laid out as one timeline --------------------------------------------------

type StepsLike = { kind: "steps"; id: string; steps: readonly { activity: Activity }[]; running: boolean; failed: number };
type ReplyLike = { kind: "reply"; id: string };

/** One line of the timeline: a run of steps, and what the agent said after it (its note). */
export type ProgressEntry<S, R> = { id: string; steps: S | null; note: R | null };

/**
 * What the chat lays out: a block on its own (your message, a card, the answer), or a run of the
 * agent's progress (step groups and the short updates between them) drawn as one timeline.
 * `live`: the run the agent is still adding to.
 */
export type ChatUnit<B> =
  | { kind: "block"; id: string; block: B }
  | { kind: "progress"; id: string; entries: ProgressEntry<Extract<B, StepsLike>, Extract<B, ReplyLike>>[]; live: boolean; steps: number; failed: number; notes: number };

/**
 * The blocks as the chat lays them out. Within a turn (your message and what came after it), a
 * reply followed by more steps is an update on the way, so it joins the timeline under the steps
 * before it; the turn's last reply stays on its own as the answer. While the agent works on the
 * newest turn, every reply in it is an update until it stops. A turn with no steps shown (the
 * answer style hides them) keeps every reply on its own, as before.
 */
export function chatUnits<B extends { kind: string; id: string }>(blocks: readonly B[], busy: boolean): ChatUnit<B>[] {
  type S = Extract<B, StepsLike>;
  type R = Extract<B, ReplyLike>;
  // Where each turn starts and ends.
  const notes = new Set<number>();
  let start = 0;
  const turn = (from: number, to: number, live: boolean) => {
    let lastSteps = -1;
    for (let i = from; i < to; i++) if (blocks[i].kind === "steps") lastSteps = i;
    if (lastSteps < 0) return;
    let answer = -1;
    if (!live) for (let i = to - 1; i > lastSteps && answer < 0; i--) if (blocks[i].kind === "reply") answer = i;
    for (let i = from; i < to; i++) if (blocks[i].kind === "reply" && i !== answer) notes.add(i);
  };
  for (let i = 0; i <= blocks.length; i++) {
    if (i === blocks.length || blocks[i].kind === "user") {
      turn(start, i, busy && i === blocks.length);
      start = i + 1;
    }
  }

  const out: ChatUnit<B>[] = [];
  let run: ProgressEntry<S, R>[] = [];
  const flush = () => {
    if (run.length === 0) return;
    let steps = 0;
    let failed = 0;
    let said = 0;
    for (const e of run) {
      steps += e.steps?.steps.length ?? 0;
      failed += e.steps?.failed ?? 0;
      if (e.note) said++;
    }
    out.push({ kind: "progress", id: `run-${run[0].id}`, entries: run, live: false, steps, failed, notes: said });
    run = [];
  };
  blocks.forEach((b, i) => {
    if (b.kind === "steps") run.push({ id: b.id, steps: b as S, note: null });
    else if (b.kind === "reply" && notes.has(i)) {
      const last = run[run.length - 1];
      if (last && last.steps && !last.note) last.note = b as R;
      else run.push({ id: b.id, steps: null, note: b as R });
    } else {
      flush();
      out.push({ kind: "block", id: b.id, block: b });
    }
  });
  flush();
  // The run still going: one with a step running, or the newest one while the agent works.
  let lastRun = -1;
  let lastUser = -1;
  out.forEach((u, i) => {
    if (u.kind === "progress") lastRun = i;
    else if (u.block.kind === "user") lastUser = i;
  });
  out.forEach((u, i) => {
    if (u.kind !== "progress") return;
    u.live = u.entries.some((e) => e.steps?.running) || (busy && i === lastRun && i > lastUser);
  });
  return out;
}

/** The summary of a finished run of progress: "Worked through 12 steps · 3 updates · 1 failed". */
export function progressLabel(u: { steps: number; notes: number; failed: number }): string {
  const parts = [u.steps > 0 ? `Worked through ${u.steps} ${u.steps === 1 ? "step" : "steps"}` : "Worked on it"];
  if (u.notes > 0) parts.push(`${u.notes} ${u.notes === 1 ? "update" : "updates"}`);
  if (u.failed > 0) parts.push(`${u.failed} failed`);
  return parts.join(" · ");
}

// --- Following new output -------------------------------------------------------------------------

/** Within this many pixels of the bottom counts as reading the newest output. */
export const NEAR_BOTTOM = 48;

/**
 * Whether the chat keeps following new output after a scroll. `top` is where the list is now,
 * `lastTop` where it was at the previous scroll (or where the chat last put it).
 *   - at the very bottom: follow (this is also where the list lands when it gets shorter);
 *   - moved up at all: the user is reading back, so stop;
 *   - moved down to near the bottom: follow again;
 *   - anything else (the content grew under a still list): no change.
 * Growth alone never stops following: it fires no scroll, and a scroll the chat made itself
 * lands where `lastTop` says.
 */
export function followAfterScroll(s: { follow: boolean; lastTop: number; top: number; scrollHeight: number; clientHeight: number }): boolean {
  const gap = s.scrollHeight - s.clientHeight - s.top;
  if (gap <= 1) return true;
  if (s.top < s.lastTop - 1) return false;
  if (gap <= NEAR_BOTTOM && s.top > s.lastTop) return true;
  return s.follow;
}
