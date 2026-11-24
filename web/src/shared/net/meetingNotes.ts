// Captions and notes (spec meeting-notes), on the office socket. Pure; parsed by
// `parseMeetingClientMessage` / `parseMeetingServerMessage` in meeting.ts, which route here.
//
// - Captions (spike choice B): the host's page hears each present person's LiveKit mic, gets the
//   words from its own backend, and sends each line as `caption { speaker, text, at }`. The room
//   passes it on only when the speaker is present and has not stopped captions, at most two a
//   second per speaker: to the host as `caption-line`, and to everyone present when the host turned
//   on "Live captions for everyone". The room keeps none of them.
// - "Stop my captions": anyone present sends `caption-stop { on }`; the room keeps who stopped in
//   the view (`noCaptions`), so the host's page never sends their audio anywhere.
// - Notes: when the host ends a meeting its agent is in, the meeting waits (`endingAt`) up to
//   `NOTES_WAIT_MS` for the host's page to send `meeting-notes { title, notes }`; the room sends
//   them to everyone who was present at the end, then the meeting ends.
// - "Show the agent this screen": the host's page sends `agent-shown { screen }` after it gave the
//   agent a still, and the room writes the line into the chat for everyone.

import { type ScreenNumber, screenNumber } from "./voice";
import { cleanLine, cleanText } from "./meetingAgent";

// --- Limits -----------------------------------------------------------------------------------

/** One caption's words. */
export const CAPTION_MAX = 500;
/** Two captions a second per speaker. */
export const CAPTION_EVERY_MS = 500;
/** A caption may say when it was spoken: at most this long before it arrives. */
export const CAPTION_LATE_MS = 120_000;
/** The notes, Markdown, in characters. */
export const NOTES_MAX = 64 * 1024;
/** How long a meeting waits for its notes once the host ends it. */
export const NOTES_WAIT_MS = 60_000;

// --- Types ------------------------------------------------------------------------------------

/** One caption: who spoke, the words, and when (ms). */
export type Caption = { speaker: string; name: string; text: string; at: number };

/** Host: a line it heard someone say. */
export type CaptionMsg = { t: "caption"; speaker: string; text: string; at: number };
/** Anyone present: stop (on) or start again (off) captions from my mic. */
export type CaptionStopMsg = { t: "caption-stop"; on: boolean };
/** Host: the meeting's notes, for everyone who was present at the end. */
export type MeetingNotesMsg = { t: "meeting-notes"; title: string; notes: string };
/** Host: it showed its agent a still of a screen. */
export type AgentShownMsg = { t: "agent-shown"; screen: ScreenNumber };

export type NotesClientMessage = CaptionMsg | CaptionStopMsg | MeetingNotesMsg | AgentShownMsg;

export type CaptionLineMsg = { t: "caption-line" } & Caption;
export type MeetingNotesServerMsg = { t: "meeting-notes"; title: string; notes: string; by: string };

export type NotesServerMessage = CaptionLineMsg | MeetingNotesServerMsg;

export const NOTES_CLIENT_TYPES: ReadonlySet<string> = new Set(["caption", "caption-stop", "meeting-notes", "agent-shown"]);
export const NOTES_SERVER_TYPES: ReadonlySet<string> = new Set(["caption-line", "meeting-notes"]);

// --- Cleaning ---------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const PEER_ID = /^[A-Za-z0-9_-]{1,40}$/;

/** A notes message's Markdown: line breaks kept, odd characters out, at most `NOTES_MAX`. */
export function cleanNotes(v: unknown): string | null {
  if (typeof v !== "string" || v.length > NOTES_MAX * 2) return null;
  return cleanText(v.replace(/\n{3,}/g, "\n\n"), NOTES_MAX);
}

/** A notes message from a client, already parsed from JSON; null when it is not one or is bad. */
export function readNotesClient(m: Obj): NotesClientMessage | null {
  switch (m.t) {
    case "caption": {
      const text = cleanLine(m.text, CAPTION_MAX);
      if (!text || typeof m.speaker !== "string" || !PEER_ID.test(m.speaker) || !isNum(m.at)) return null;
      return { t: "caption", speaker: m.speaker, text, at: m.at };
    }
    case "caption-stop":
      return typeof m.on === "boolean" ? { t: "caption-stop", on: m.on } : null;
    case "meeting-notes": {
      const title = cleanLine(m.title, 120);
      const notes = cleanNotes(m.notes);
      return title && notes ? { t: "meeting-notes", title, notes } : null;
    }
    case "agent-shown": {
      const screen = screenNumber(m.screen);
      return screen ? { t: "agent-shown", screen } : null;
    }
    default:
      return null;
  }
}

/** A notes message from the server; null when it is not one or is bad. */
export function readNotesServer(m: Obj): NotesServerMessage | null {
  switch (m.t) {
    case "caption-line": {
      const text = cleanLine(m.text, CAPTION_MAX);
      const name = cleanLine(m.name, 24);
      if (!text || !name || typeof m.speaker !== "string" || !PEER_ID.test(m.speaker) || !isNum(m.at)) return null;
      return { t: "caption-line", speaker: m.speaker, name, text, at: m.at };
    }
    case "meeting-notes": {
      const title = cleanLine(m.title, 120);
      const notes = cleanNotes(m.notes);
      const by = cleanLine(m.by, 24) ?? "";
      return title && notes ? { t: "meeting-notes", title, notes, by } : null;
    }
    default:
      return null;
  }
}

// --- Rules, shared by the room, the page and their tests ---------------------------------------

export type CaptionVerdict = { ok: true; at: number } | { ok: false; why: "not-host" | "absent" | "stopped" | "no-agent" | "off" };

/**
 * Whether the room passes a caption on: from the host, while the agent is in and the transcript is
 * on, about someone present who has not stopped captions. `at` is kept when it is recent, else now.
 * (Pacing is the room's own counter.)
 */
export function captionVerdict(
  view: { hostId: string; present: readonly { id: string }[]; agent: unknown; transcript: boolean; noCaptions: readonly string[] },
  from: string,
  speaker: string,
  at: number,
  now: number,
): CaptionVerdict {
  if (from !== view.hostId) return { ok: false, why: "not-host" };
  if (!view.agent) return { ok: false, why: "no-agent" };
  if (!view.transcript) return { ok: false, why: "off" };
  if (!view.present.some((p) => p.id === speaker)) return { ok: false, why: "absent" };
  if (view.noCaptions.includes(speaker)) return { ok: false, why: "stopped" };
  return { ok: true, at: at <= now && now - at <= CAPTION_LATE_MS ? at : now };
}

/** Who stopped captions, after `id` turned theirs off (`on`) or back on. */
export function setNoCaptions(list: readonly string[], id: string, on: boolean): string[] {
  const rest = list.filter((x) => x !== id);
  return on ? [...rest, id] : rest;
}

/** The people the host's page may hear for captions now: present, not stopped, not the floor's holder. */
export function captionTargets(view: { present: readonly { id: string }[]; noCaptions: readonly string[]; agent: unknown; transcript: boolean }, floor: string | null): string[] {
  if (!view.agent || !view.transcript) return [];
  return view.present.map((p) => p.id).filter((id) => !view.noCaptions.includes(id) && id !== floor);
}

/** The chat's line when the host showed the agent a screen. */
export const shownLine = (host: string, screen: ScreenNumber): string => `${host} showed the agent screen ${screen}`;

/** Whether the room is waiting for notes and for how long still (ms, never below 0). */
export const notesLeft = (endingAt: number | null, now: number): number => (endingAt === null ? 0 : Math.max(0, NOTES_WAIT_MS - (now - endingAt)));
