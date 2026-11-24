// The meeting agent's messages (spec meeting-agent), on the office socket. Pure; parsed by
// `parseMeetingClientMessage` / `parseMeetingServerMessage` in meeting.ts, which route here.
//
// The agent runs on the host's Mac, through the host's backend. Only its public face passes through
// the office room: its name, its look, its state in words, its answers and its boards. The host's
// office page is the bridge: it sends those for the agent, and alone hears the asks.
//
// - Chat: anyone present sends `meeting-chat`; the room stamps it and sends everyone present a
//   `meeting-chat-line`. A joiner gets the last lines as one `meeting-chat-log`.
// - Asks: `agent-ask` (a chat line starting with @Name) is a chat line for everyone and, when the
//   host's "Who can ask" allows it, an `agent-asked` to the host alone. The host's page answers
//   through `agent-say` (a line from the agent) and keeps each ask's `ask-status`.
// - Boards: the host's page sends `board-put` / `board-clear` for its agent; the room keeps each
//   board while the meeting lasts and sends it to everyone (`board`), and to joiners.
// - Voice (spec meeting-agent-voice): the agent floor is the right to talk to the agent out loud,
//   held by one person at a time. Anyone present claims it (`agent-floor-claim`, hold T) and lets
//   go (`agent-floor-release`); the room sends `agent-floor { holder }` to everyone and releases it
//   when the holder leaves the hall or the office, or after `FLOOR_MAX_MS`. The host's page feeds
//   the holder's voice to its meeting voice and writes each exchange into the chat: the person's
//   question with `agent-heard`, the spoken answer with `agent-say { voice: true }`.

import { type ScreenNumber, screenNumber } from "./voice";

// --- Limits -----------------------------------------------------------------------------------

/** A person's chat line or ask. */
export const CHAT_MAX = 1000;
/** An answer from the agent (host only, inside the host's larger frame). */
export const ANSWER_MAX = 4000;
/** The agent's state in words ("Putting up a timeline"). */
export const AGENT_WORDS_MAX = 40;
/** The agent's name on its tag. */
export const AGENT_NAME_MAX = 24;
/** A guest's note with "Suggest context". */
export const SUGGEST_MAX = 300;
/** A board's HTML, in UTF-8 bytes. */
export const BOARD_HTML_MAX = 200 * 1024;
/** The host's frame cap on the office socket (a board with its picture and JSON escapes). */
export const HOST_FRAME_MAX = 256 * 1024;
/** Chat lines the room keeps (in memory) and sends to joiners. */
export const CHAT_KEEP = 200;
/** Agenda items on the brief, and their length. */
export const AGENDA_MAX = 8;
export const AGENDA_ITEM_MAX = 80;
/** Rates, per person: one ask per 3 s, one chat line per second, one board per screen per second. */
export const ASK_EVERY_MS = 3000;
export const CHAT_EVERY_MS = 1000;
export const BOARD_EVERY_MS = 1000;
/** The longest anyone holds the agent floor; the room lets go for them after this. */
export const FLOOR_MAX_MS = 60_000;

// --- Types ------------------------------------------------------------------------------------

/** Who may ask the agent: everyone present, or only the host. */
export type AskPolicy = "everyone" | "host";

/**
 * The agent as everyone sees it: its name, its avatar id (the character catalog's), its state in
 * words, and whether it can talk (the host's backend has a voice key; spec meeting-agent-voice).
 */
export type MeetingAgentFace = { name: string; look: string; words: string; voice: boolean };

/** `note`: a line the room writes itself ("Maya showed the agent screen 2", spec meeting-notes). */
export type ChatKind = "say" | "ask" | "agent" | "note";
export type ChatLine = {
  id: string;
  /** A presence id, or "agent". */
  from: string;
  name: string;
  text: string;
  at: number;
  kind: ChatKind;
  /** On an agent's answer: the ask it answers. On an ask: its own id. */
  askId?: string;
  /** Said out loud (spec meeting-agent-voice): a person's spoken question, or the agent's spoken answer. */
  voice?: true;
};

export type AskStatus = "queued" | "working" | "answered" | "failed";

/** What a board's picture says from afar (the space kit's read of its HTML). */
export type BoardPicture = { title: string; summary: string; highlights: { label: string; value: string }[]; kind: string | null };

export type BoardPayload = { screen: ScreenNumber; boardId: string; title: string; html: string; picture: BoardPicture };

/** Host: bring an agent in (or take it out with null); `voice` when it can talk. */
export type MeetingAgentMsg = { t: "meeting-agent"; agent: { name: string; look: string; voice?: boolean } | null };
/** Host: the agent's state in words. */
export type AgentStateMsg = { t: "agent-state"; words: string };
/** Anyone present: a chat line. */
export type MeetingChatMsg = { t: "meeting-chat"; text: string };
/** Anyone present: an ask to the agent (the whole line, @Name first). */
export type AgentAskMsg = { t: "agent-ask"; text: string };
/** Host: the agent's answer to an ask (or "" for a line of its own); `voice` when it said it out loud. */
export type AgentSayMsg = { t: "agent-say"; text: string; askId: string; voice?: boolean };
/** Host: where an ask stands. */
export type AskStatusMsg = { t: "ask-status"; askId: string; status: AskStatus };
/** Host: a board onto a screen. */
export type BoardPutMsg = { t: "board-put" } & BoardPayload;
/** Host: the agent took a board down. */
export type BoardClearMsg = { t: "board-clear"; screen: ScreenNumber };
/** Host: the brief's title and agenda, for the screens' empty picture. */
export type MeetingBriefMsg = { t: "meeting-brief"; title: string; agenda: string[] };
/** A guest: a note asking the host to attach something. */
export type SuggestContextMsg = { t: "suggest-context"; note: string };
/** Anyone present: take the agent floor (hold T). */
export type AgentFloorClaimMsg = { t: "agent-floor-claim" };
/** The holder: let go of it. */
export type AgentFloorReleaseMsg = { t: "agent-floor-release" };
/** Host: what the meeting voice heard a person say to the agent, for the chat. */
export type AgentHeardMsg = { t: "agent-heard"; from: string; text: string };

export type AgentClientMessage =
  | MeetingAgentMsg
  | AgentStateMsg
  | MeetingChatMsg
  | AgentAskMsg
  | AgentSayMsg
  | AskStatusMsg
  | BoardPutMsg
  | BoardClearMsg
  | MeetingBriefMsg
  | SuggestContextMsg
  | AgentFloorClaimMsg
  | AgentFloorReleaseMsg
  | AgentHeardMsg;

export type ChatLineMsg = { t: "meeting-chat-line"; line: ChatLine };
export type ChatLogMsg = { t: "meeting-chat-log"; lines: ChatLine[] };
/** To the host: an ask for its agent. */
export type AgentAskedMsg = { t: "agent-asked"; askId: string; from: string; name: string; text: string };
export type AgentStateServerMsg = { t: "agent-state"; words: string };
export type AskStatusServerMsg = { t: "ask-status"; askId: string; status: AskStatus };
export type BoardMsg = { t: "board" } & BoardPayload;
/** To one person: why the room did not take what they sent. */
export type MeetingNoteMsg = { t: "meeting-note"; text: string };
/** To the host: a guest suggests context. */
export type ContextSuggestedMsg = { t: "context-suggested"; from: string; name: string; note: string; at: number };
/** To everyone: who holds the agent floor now (null: nobody). */
export type AgentFloorMsg = { t: "agent-floor"; holder: string | null };

export type AgentServerMessage = ChatLineMsg | ChatLogMsg | AgentAskedMsg | AgentStateServerMsg | AskStatusServerMsg | BoardMsg | MeetingNoteMsg | ContextSuggestedMsg | AgentFloorMsg;

export const AGENT_CLIENT_TYPES: ReadonlySet<string> = new Set([
  "meeting-agent",
  "agent-state",
  "meeting-chat",
  "agent-ask",
  "agent-say",
  "ask-status",
  "board-put",
  "board-clear",
  "meeting-brief",
  "suggest-context",
  "agent-floor-claim",
  "agent-floor-release",
  "agent-heard",
]);
export const AGENT_SERVER_TYPES: ReadonlySet<string> = new Set([
  "meeting-chat-line",
  "meeting-chat-log",
  "agent-asked",
  "agent-state",
  "ask-status",
  "board",
  "meeting-note",
  "context-suggested",
  "agent-floor",
]);

// --- Cleaning ---------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const PEER_ID = /^[A-Za-z0-9_-]{1,40}$/;
export const BOARD_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ASK_ID = /^[A-Za-z0-9_-]{1,40}$/;
const LOOK = /^[A-Za-z0-9_-]{1,64}$/;
const STATUSES: readonly AskStatus[] = ["queued", "working", "answered", "failed"];
// Control and formatting characters (bidi overrides, zero-width), kept out of every line.
const ODD = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;

/** One line of text: odd characters out, runs of spaces kept as one, cut to `max` characters. Null if empty. */
export function cleanLine(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(ODD, " ").replace(/[ \t\r\n]+/g, " ").trim();
  if (!s) return null;
  return Array.from(s).slice(0, max).join("").trim() || null;
}

/** Text that may keep its line breaks (chat lines, answers): at most two blank lines in a row. */
export function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v
    .replace(/\r\n?/g, "\n")
    .replace(ODD, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!s) return null;
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max - 1).join("").trimEnd() + "…" : s;
}

/** The UTF-8 size of a string (what the board cap counts). */
export function utf8Bytes(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

function cleanPicture(v: unknown, title: string): BoardPicture {
  const p = isObj(v) ? v : {};
  const highlights: BoardPicture["highlights"] = [];
  for (const h of Array.isArray(p.highlights) ? p.highlights : []) {
    if (!isObj(h)) continue;
    const label = cleanLine(h.label, 40);
    const value = cleanLine(h.value, 40);
    if (label && value) highlights.push({ label, value });
    if (highlights.length >= 4) break;
  }
  return {
    title: cleanLine(p.title, 80) ?? title,
    summary: cleanLine(p.summary, 200) ?? "",
    highlights,
    kind: typeof p.kind === "string" && /^[a-z]{1,16}$/.test(p.kind) ? p.kind : null,
  };
}

function cleanBoard(m: Obj): BoardPayload | null {
  const screen = screenNumber(m.screen);
  if (!screen || typeof m.boardId !== "string" || !BOARD_ID.test(m.boardId) || typeof m.html !== "string") return null;
  if (utf8Bytes(m.html) > BOARD_HTML_MAX) return null;
  const title = cleanLine(m.title, 80) ?? "Board";
  return { screen, boardId: m.boardId, title, html: m.html, picture: cleanPicture(m.picture, title) };
}

/** The agent as the room shows it, or null. */
export function cleanAgentFace(v: unknown): MeetingAgentFace | null {
  if (!isObj(v)) return null;
  const name = cleanLine(v.name, AGENT_NAME_MAX);
  if (!name || typeof v.look !== "string" || !LOOK.test(v.look)) return null;
  return { name, look: v.look, words: cleanLine(v.words, AGENT_WORDS_MAX) ?? "", voice: v.voice === true };
}

export function cleanAgenda(v: unknown): string[] {
  const out: string[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const item = cleanLine(x, AGENDA_ITEM_MAX);
    if (item) out.push(item);
    if (out.length >= AGENDA_MAX) break;
  }
  return out;
}

/** An agent message from a client, already parsed from JSON; null when it is not one or is bad. */
export function readAgentClient(m: Obj): AgentClientMessage | null {
  switch (m.t) {
    case "meeting-agent": {
      if (m.agent === null) return { t: "meeting-agent", agent: null };
      const face = cleanAgentFace({ ...(isObj(m.agent) ? m.agent : {}), words: "" });
      return face ? { t: "meeting-agent", agent: { name: face.name, look: face.look, voice: face.voice } } : null;
    }
    case "agent-state":
      return { t: "agent-state", words: cleanLine(m.words, AGENT_WORDS_MAX) ?? "" };
    case "meeting-chat":
    case "agent-ask": {
      const text = cleanText(m.text, CHAT_MAX);
      return text && typeof m.text === "string" && m.text.length <= CHAT_MAX * 2 ? { t: m.t, text } : null;
    }
    case "agent-say": {
      const text = cleanText(m.text, ANSWER_MAX);
      const askId = typeof m.askId === "string" && (m.askId === "" || ASK_ID.test(m.askId)) ? m.askId : null;
      if (!text || askId === null) return null;
      return m.voice === true ? { t: "agent-say", text, askId, voice: true } : { t: "agent-say", text, askId };
    }
    case "ask-status":
      return typeof m.askId === "string" && ASK_ID.test(m.askId) && STATUSES.includes(m.status as AskStatus) ? { t: "ask-status", askId: m.askId, status: m.status as AskStatus } : null;
    case "board-put": {
      const b = cleanBoard(m);
      return b ? { t: "board-put", ...b } : null;
    }
    case "board-clear": {
      const screen = screenNumber(m.screen);
      return screen ? { t: "board-clear", screen } : null;
    }
    case "meeting-brief": {
      const title = cleanLine(m.title, 80);
      return title ? { t: "meeting-brief", title, agenda: cleanAgenda(m.agenda) } : null;
    }
    case "suggest-context": {
      const note = cleanLine(m.note, SUGGEST_MAX);
      return note ? { t: "suggest-context", note } : null;
    }
    case "agent-floor-claim":
    case "agent-floor-release":
      return { t: m.t };
    case "agent-heard": {
      const text = cleanText(m.text, CHAT_MAX);
      return text && typeof m.text === "string" && typeof m.from === "string" && PEER_ID.test(m.from) && m.text.length <= CHAT_MAX * 2 ? { t: "agent-heard", from: m.from, text } : null;
    }
    default:
      return null;
  }
}

function cleanChatLine(v: unknown): ChatLine | null {
  if (!isObj(v) || typeof v.id !== "string" || !ASK_ID.test(v.id) || typeof v.from !== "string" || !(v.from === "agent" || PEER_ID.test(v.from)) || !isNum(v.at)) return null;
  const kind: ChatKind | null = v.kind === "say" || v.kind === "ask" || v.kind === "agent" || v.kind === "note" ? v.kind : null;
  const name = cleanLine(v.name, AGENT_NAME_MAX);
  const text = cleanText(v.text, kind === "agent" ? ANSWER_MAX : CHAT_MAX);
  if (!kind || !name || !text) return null;
  const line: ChatLine = { id: v.id, from: v.from, name, text, at: v.at, kind };
  if (typeof v.askId === "string" && ASK_ID.test(v.askId)) line.askId = v.askId;
  if (v.voice === true && (kind === "ask" || kind === "agent")) line.voice = true;
  return line;
}

/** An agent message from the server, already parsed from JSON; null when it is not one or is bad. */
export function readAgentServer(m: Obj): AgentServerMessage | null {
  switch (m.t) {
    case "meeting-chat-line": {
      const line = cleanChatLine(m.line);
      return line ? { t: "meeting-chat-line", line } : null;
    }
    case "meeting-chat-log": {
      const lines = (Array.isArray(m.lines) ? m.lines : []).map(cleanChatLine).filter((l): l is ChatLine => l !== null).slice(-CHAT_KEEP);
      return { t: "meeting-chat-log", lines };
    }
    case "agent-asked": {
      const text = cleanText(m.text, CHAT_MAX);
      const name = cleanLine(m.name, AGENT_NAME_MAX);
      if (typeof m.askId !== "string" || !ASK_ID.test(m.askId) || typeof m.from !== "string" || !PEER_ID.test(m.from) || !text || !name) return null;
      return { t: "agent-asked", askId: m.askId, from: m.from, name, text };
    }
    case "agent-state":
      return { t: "agent-state", words: cleanLine(m.words, AGENT_WORDS_MAX) ?? "" };
    case "ask-status":
      return typeof m.askId === "string" && ASK_ID.test(m.askId) && STATUSES.includes(m.status as AskStatus) ? { t: "ask-status", askId: m.askId, status: m.status as AskStatus } : null;
    case "board": {
      const b = cleanBoard(m);
      return b ? { t: "board", ...b } : null;
    }
    case "meeting-note": {
      const text = cleanLine(m.text, 200);
      return text ? { t: "meeting-note", text } : null;
    }
    case "context-suggested": {
      const note = cleanLine(m.note, SUGGEST_MAX);
      const name = cleanLine(m.name, AGENT_NAME_MAX);
      if (typeof m.from !== "string" || !PEER_ID.test(m.from) || !note || !name) return null;
      return { t: "context-suggested", from: m.from, name, note, at: isNum(m.at) ? m.at : 0 };
    }
    case "agent-floor":
      if (m.holder === null) return { t: "agent-floor", holder: null };
      return typeof m.holder === "string" && PEER_ID.test(m.holder) ? { t: "agent-floor", holder: m.holder } : null;
    default:
      return null;
  }
}

// --- Rules, shared by the room, the page and their tests ---------------------------------------

/** Whether `text` asks the agent: it starts with @ and the agent's name (any case), then a break. */
export function asksAgent(text: string, agentName: string): boolean {
  const t = text.trimStart();
  if (!t.startsWith("@") || !agentName) return false;
  const name = agentName.toLowerCase();
  const head = t.slice(1, 1 + name.length).toLowerCase();
  if (head !== name) return false;
  const next = t.charAt(1 + name.length);
  return next === "" || /[\s,:;.!?]/.test(next);
}

/** The ask without its @Name. */
export function askBody(text: string, agentName: string): string {
  return asksAgent(text, agentName) ? text.trimStart().slice(1 + agentName.length).replace(/^[\s,:;]+/, "").trim() : text.trim();
}

/** Whether `from` may ask under `policy`. */
export const mayAsk = (policy: AskPolicy, hostId: string, from: string): boolean => policy === "everyone" || from === hostId;

/** The room's line to someone who may not ask. */
export const onlyHostLine = (agentName: string, hostName: string): string => `Only ${hostName} can ask ${agentName} in this meeting.`;

/** The words a screen's line says for an agent's state: never a dot, always a word. */
export const agentWordsOr = (words: string): string => words || "Ready";

// --- The agent floor (spec meeting-agent-voice), shared by the room, the page and their tests ----

/** Who holds the floor and since when (the room keeps it with the meeting). */
export type AgentFloor = { holder: string; since: number };

export type FloorVerdict = { ok: true } | { ok: false; why: "absent" | "no-agent" | "no-voice" | "policy" | "busy"; holder: string | null };

/**
 * Whether `from` may take the agent floor: present in the meeting, an agent is in and can talk,
 * "Who can ask" allows them, and nobody else holds it (holding it already is fine).
 */
export function floorVerdict(
  view: { present: readonly { id: string }[]; agent: Pick<MeetingAgentFace, "voice"> | null; askPolicy: AskPolicy; hostId: string },
  floor: AgentFloor | null,
  from: string,
): FloorVerdict {
  const holder = floor?.holder ?? null;
  if (!view.present.some((p) => p.id === from)) return { ok: false, why: "absent", holder };
  if (!view.agent) return { ok: false, why: "no-agent", holder };
  if (!view.agent.voice) return { ok: false, why: "no-voice", holder };
  if (!mayAsk(view.askPolicy, view.hostId, from)) return { ok: false, why: "policy", holder };
  if (holder && holder !== from) return { ok: false, why: "busy", holder };
  return { ok: true };
}

/**
 * The floor as it should stand now: let go when its holder is no longer present, the agent left or
 * went quiet, or it was held `FLOOR_MAX_MS` or more.
 */
export function floorNow(
  view: { present: readonly { id: string }[]; agent: Pick<MeetingAgentFace, "voice"> | null } | null,
  floor: AgentFloor | null,
  now: number,
): AgentFloor | null {
  if (!floor || !view) return null;
  if (!view.agent?.voice || !view.present.some((p) => p.id === floor.holder)) return null;
  return now - floor.since >= FLOOR_MAX_MS ? null : floor;
}

/** The chat's head for a spoken question: "Maya to Ava". */
export const spokenTo = (name: string, agentName: string): string => `${name} to ${agentName}`;
