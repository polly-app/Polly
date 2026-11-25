// Small pieces the call card, the setup and Needs you share: numbers and times in words, the
// status line, glyphs, and a clock that ticks while a call is on.

import { useEffect, useState } from "react";
import type { Call, CallStatus, Outcome } from "./types";

/** A number as people read it: +91 98765 43210, +1 (415) 555-0100; others as given. */
export function sayNumber(n: string): string {
  if (/^\+91\d{10}$/.test(n)) return `+91 ${n.slice(3, 8)} ${n.slice(8)}`;
  if (/^\+1\d{10}$/.test(n)) return `+1 (${n.slice(2, 5)}) ${n.slice(5, 8)}-${n.slice(8)}`;
  if (/^\+44\d{10}$/.test(n)) return `+44 ${n.slice(3, 7)} ${n.slice(7)}`;
  return n;
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Seconds since `since` (epoch seconds), ticking once a second while `on`. */
export function useElapsed(since: number, on: boolean): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (!on) return;
    setNow(Date.now() / 1000);
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, [on]);
  return since ? now - since : 0;
}

export const OUTCOME_WORD: Record<Outcome, string> = {
  done: "Done",
  partly: "Partly done",
  not_done: "Not done",
  unknown: "Call ended",
};

/** The status in a word or two, and its tone. */
export function statusLine(call: Pick<Call, "status" | "result" | "error" | "endedBy">): { word: string; tone: "muted" | "live" | "good" | "warn" | "bad" } {
  const by: Record<CallStatus, { word: string; tone: "muted" | "live" | "good" | "warn" | "bad" }> = {
    needs_setup: { word: "Needs setup", tone: "warn" },
    waiting: { word: "Waiting for you", tone: "warn" },
    ringing: { word: "Ringing", tone: "live" },
    live: { word: "On the call", tone: "live" },
    wrapping: { word: "Wrapping up", tone: "muted" },
    done: { word: "Call ended", tone: "muted" },
    failed: { word: "Did not go through", tone: "bad" },
    cancelled: { word: "Cancelled", tone: "muted" },
  };
  if (call.status === "done" && call.endedBy === "takeover") return { word: "You took over", tone: "muted" };
  if (call.status === "done" && call.result) {
    const o = call.result.outcome;
    return { word: OUTCOME_WORD[o], tone: o === "done" ? "good" : o === "partly" ? "warn" : "muted" };
  }
  return by[call.status];
}

export function PhoneGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5.5 3.5h3l1.6 4.2-2 1.3a11 11 0 0 0 6.9 6.9l1.3-2 4.2 1.6v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 3.5 5.7a2 2 0 0 1 2-2.2z" />
    </svg>
  );
}

export function Glyph({ d, size = 14 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export const GLYPH = {
  check: "M3.5 8.5l3 3 6-7",
  cross: "M4.5 4.5l7 7M11.5 4.5l-7 7",
  half: "M3 8h10",
  lock: "M4.5 7V5.5a3.5 3.5 0 017 0V7M3.5 7h9v6.5h-9z",
  play: "M5.5 3.8v8.4L12 8z",
  stop: "M4.5 4.5h7v7h-7z",
  chevron: "M4.5 6.5L8 10l3.5-3.5",
  copy: "M5.5 5.5V3.5h7v7h-2M3.5 5.5h7v7h-7z",
  redo: "M12.5 5.5A5 5 0 1 0 13 9M12.5 2.5v3h-3",
  hand: "M5.5 8V3.8a1 1 0 012 0V7.5M7.5 7V2.8a1 1 0 012 0V7M9.5 7.3V3.8a1 1 0 012 0v5.4c0 2.7-1.8 4.8-4.4 4.8-1.6 0-2.7-.7-3.6-2L2 9.2a1 1 0 011.6-1.2l1.9 1.8",
};
