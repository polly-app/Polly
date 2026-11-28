// The voice's caption in step with its audio (voice mode). Pure, so it runs in tests.
//
// The live model's transcript of what it says arrives in pieces, usually a little ahead of the
// audio. The card shows the words already spoken in the ink colour and the rest muted. How far the
// voice has got is read from the audio clock: the words are spread over the turn's audio, at no
// faster than a speaking pace, so text that runs ahead of its audio is not marked spoken early.

import type { WorkLine } from "./voiceClient";

/** The current voice turn's audio on the AudioContext clock (seconds): first chunk's start, the
 *  end of what is queued. */
export type AudioSpan = { start: number; end: number };

/** A comfortable speaking pace: seconds per word. Text is never marked spoken faster than this. */
export const SECONDS_PER_WORD = 0.32;

export const wordsOf = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/**
 * How many of `total` words have been spoken at `now`. With no audio yet, none; once all queued
 * audio has played, all of them.
 */
export function spokenWords(total: number, span: AudioSpan | null, now: number, perWord = SECONDS_PER_WORD): number {
  if (total <= 0) return 0;
  if (!span) return 0;
  if (now >= span.end && span.end > span.start) return total;
  const length = Math.max(span.end - span.start, total * perWord);
  const played = Math.max(0, now - span.start);
  return Math.min(total, Math.floor((played / length) * total));
}

/** The caption split into what is spoken and what is still ahead. */
export function splitCaption(text: string, spoken: number): { said: string; ahead: string } {
  const words = wordsOf(text);
  const n = Math.max(0, Math.min(words.length, spoken));
  return { said: words.slice(0, n).join(" "), ahead: words.slice(n).join(" ") };
}

/** The call's running time: "0:07", "1:42", "1:02:05". */
export function callTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** The card's work line: "Chief is working · 0:38", "Waiting for your answer", "Reconnecting". */
export function workText(work: WorkLine | null, now = Date.now()): string {
  if (!work) return "";
  if (work.line === "waiting") return "Waiting for your answer";
  if (work.line === "reconnecting") return "Reconnecting";
  if (work.line === "stuck") return `${work.who ?? "The agent"} is stuck${work.detail ? `: ${work.detail}` : ""}`;
  const since = work.since ? callTime(now - work.since * 1000) : "";
  return `${work.who ?? "The agent"} is working${since ? ` · ${since}` : ""}`;
}
