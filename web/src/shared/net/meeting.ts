// Meeting messages (spec meetings), on the office socket. Pure, like the rest of this folder:
// imported by the web office and by the server (`server/src/officeRoom.ts`), which keeps the one
// meeting an office may hold.
//
// - A meeting has a title, a host, the people the host asked in (`invited`), and who of them is in
//   the Meeting floor's hall now (`present`, each with a seat at the round table or none).
// - Joining is not a message: presence already carries where everyone is, so the room sees an
//   invited person walk into the hall (`inMeetingHall`).
// - The room answers every change with a `meeting` broadcast, and sends it to each person who joins.
//
// Later specs (meeting-screens, meeting-agent, meeting-notes) add their messages here.

import { NOTES_CLIENT_TYPES, NOTES_SERVER_TYPES, type NotesClientMessage, type NotesServerMessage, readNotesClient, readNotesServer } from "./meetingNotes";
import { AGENT_CLIENT_TYPES, AGENT_SERVER_TYPES, type AgentClientMessage, type AgentServerMessage, type AskPolicy, cleanAgenda, cleanAgentFace, HOST_FRAME_MAX, type MeetingAgentFace, readAgentClient, readAgentServer } from "./meetingAgent";
import { MAX_PEOPLE, type PeerState } from "./protocol";
import { type ScreenNumber, screenNumber } from "./voice";

// --- The hall ---------------------------------------------------------------------------------

/** The Meeting floor: HQ level 28. */
export const MEETING_SPACE = { id: "hq", level: 28 } as const;

/**
 * The meeting hall, in HQ-local metres (+z toward the plaza): inside the oak slat screens round the
 * table, up to the glass. The floor's layout (`interior/meetingFloor.ts`) takes it from here, and a
 * test checks it against the hall's walls.
 */
export const MEETING_HALL_RECT = { x0: -6.74, z0: 1.08, x1: 6.74, z1: 16.9 } as const;

/** Standing in a doorway does not count as in the hall: the rect is shrunk by this much. */
export const HALL_DOOR_INSET = 0.2;

/**
 * The HQ's frame in the world: its centre and its turn (`LOTS[0]` in `world/city.ts`, the tower
 * turned to face the first avenue at 0.35 rad). A web test checks it against the real lot.
 */
export const HQ_FRAME = { x: 0, z: 0, ry: Math.PI / 2 - 0.35 } as const;
const HQ_COS = Math.cos(HQ_FRAME.ry);
const HQ_SIN = Math.sin(HQ_FRAME.ry);

/** World (x, z) to HQ-local (x, z). */
export function hqLocal(x: number, z: number): [number, number] {
  const dx = x - HQ_FRAME.x;
  const dz = z - HQ_FRAME.z;
  return [HQ_COS * dx - HQ_SIN * dz, HQ_SIN * dx + HQ_COS * dz];
}

/** HQ-local (x, z) inside the hall, past its doorways. */
export function inHallRect(x: number, z: number): boolean {
  const r = MEETING_HALL_RECT;
  const m = HALL_DOOR_INSET;
  return x >= r.x0 + m && x <= r.x1 - m && z >= r.z0 + m && z <= r.z1 - m;
}

/** A person (by their presence state) is inside the meeting hall on the Meeting floor. */
export function inMeetingHall(s: Pick<PeerState, "p" | "sp"> | null): boolean {
  if (!s || s.sp.k !== "building" || s.sp.id !== MEETING_SPACE.id || s.sp.level !== MEETING_SPACE.level) return false;
  const [x, z] = hqLocal(s.p[0], s.p[2]);
  return inHallRect(x, z);
}

/** A person is on the Meeting floor at all (asking to join is only taken from there). */
export const onMeetingFloor = (s: Pick<PeerState, "sp"> | null): boolean =>
  !!s && s.sp.k === "building" && s.sp.id === MEETING_SPACE.id && s.sp.level === MEETING_SPACE.level;

// --- Seats and limits -------------------------------------------------------------------------

/** Places round the table. */
export const MEETING_SEAT_COUNT = 12;
/** The agent's place (the head of the table); never given to a person. */
export const MEETING_AGENT_SEAT = 0;
/** Titles after trimming. */
export const MEETING_TITLE_MAX = 80;
/** With nobody in the hall this long, the meeting ends (a reload does not end it). */
export const MEETING_GRACE_MS = 60_000;
/** One ask to join per socket per this long. */
export const ASK_JOIN_MS = 10_000;

/**
 * The order seats are given in. At a round table only the people across from you are in view, so
 * the first three sit a third of the way round from each other (1, 5, 9), the next three between
 * them, and so on: however many come, they face each other. Never the agent's seat (0).
 */
export const SEAT_ORDER: readonly number[] = [1, 5, 9, 3, 7, 11, 2, 6, 10, 4, 8];

/** The next free seat for a person in `SEAT_ORDER`; null when all 11 are taken. */
export function freeSeat(taken: Iterable<number | null>): number | null {
  const used = new Set(taken);
  return SEAT_ORDER.find((s) => !used.has(s)) ?? null;
}

// --- Screens (spec meeting-screens) -------------------------------------------------------------

/** A board an agent put on a screen (filled by `meeting-agent`). */
export type BoardContent = { kind: "board"; boardId: string; title: string };

/** What one of the hall's four screens shows: nothing (the meeting's picture), a person's desktop, or a board. */
export type ScreenContent = { kind: "empty" } | { kind: "share"; holder: string } | BoardContent;

/** Screens 1 to 4, in order (index 0 is Screen 1). */
export type MeetingScreens = [ScreenContent, ScreenContent, ScreenContent, ScreenContent];

export const SCREEN_NUMBERS: readonly ScreenNumber[] = [1, 2, 3, 4];

export const emptyScreens = (): MeetingScreens => [{ kind: "empty" }, { kind: "empty" }, { kind: "empty" }, { kind: "empty" }];

// --- Messages ---------------------------------------------------------------------------------

export type MeetingPresent = { id: string; seat: number | null; since: number };

export type MeetingView = {
  /** 64 random bits, hex. */
  id: string;
  title: string;
  hostId: string;
  /** Presence ids the host asked in (the host first), at most `MAX_PEOPLE`. */
  invited: string[];
  /** Invited people inside the hall now, by when they came in. */
  present: MeetingPresent[];
  startedAt: number;
  /** What each screen shows (spec meeting-screens). */
  screens: MeetingScreens;
  /** The host allows two shares at once (one by default). */
  twoShares: boolean;
  /** The host's agent in the agent's seat (spec meeting-agent), or null. */
  agent: MeetingAgentFace | null;
  /** Who may ask the agent (the host's "Who can ask"). */
  askPolicy: AskPolicy;
  /** The brief's agenda, for the screens' picture (the host's backend keeps the full brief). */
  agenda: string[];
  /** Captions are written for the host's record (spec meeting-notes): "Transcript on". */
  transcript: boolean;
  /** The host's "Live captions for everyone". */
  liveCaptions: boolean;
  /** People who stopped captions from their own mic. */
  noCaptions: string[];
  /** When the host ended the meeting and it waits for the agent's notes, or null. */
  endingAt: number | null;
};

export type MeetingStartMsg = { t: "meeting-start"; title: string; invited: string[] };
export type MeetingInviteMsg = { t: "meeting-invite"; ids: string[] };
export type MeetingAskJoinMsg = { t: "meeting-ask-join" };
export type MeetingLetInMsg = { t: "meeting-let-in"; id: string };
export type MeetingHostMsg = { t: "meeting-host"; id: string };
/** Host: end the meeting (`now`: without waiting for the notes). */
export type MeetingEndMsg = { t: "meeting-end"; now?: true };
/** Host: end the share or remove the board on a screen. */
export type ScreenClearMsg = { t: "screen-clear"; screen: ScreenNumber };
/** Host: move what a screen shows to another, swapping the two. */
export type ScreenMoveMsg = { t: "screen-move"; from: ScreenNumber; to: ScreenNumber };
/** Host: the meeting's settings (either or both). */
export type MeetingSettingsMsg = { t: "meeting-settings"; twoShares?: boolean; askPolicy?: AskPolicy; transcript?: boolean; liveCaptions?: boolean };
export type MeetingClientMessage =
  | MeetingStartMsg
  | MeetingInviteMsg
  | MeetingAskJoinMsg
  | MeetingLetInMsg
  | MeetingHostMsg
  | MeetingEndMsg
  | ScreenClearMsg
  | ScreenMoveMsg
  | MeetingSettingsMsg
  | AgentClientMessage
  | NotesClientMessage;

export type MeetingMsg = { t: "meeting"; m: MeetingView | null };
/** To the host: someone on the floor asks to come in. */
export type MeetingAskedMsg = { t: "meeting-asked"; id: string; name: string };
export type MeetingServerMessage = MeetingMsg | MeetingAskedMsg | AgentServerMessage | NotesServerMessage;

// --- Guards -----------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const PEER_ID = /^[A-Za-z0-9_-]{1,40}$/;
const MEETING_ID = /^[0-9a-f]{16}$/;
const BOARD_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Client meeting messages are small (the biggest is a start with 16 ids), but for chat lines and the host's boards. */
const MAX_CLIENT = 1024;
const MAX_CHAT_FRAME = 2048;

function parse(raw: unknown, max = Infinity): Obj | null {
  if (typeof raw !== "string" || raw.length > max) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/** Trimmed, control and formatting characters removed, at most `MEETING_TITLE_MAX` characters. Null if empty. */
export function cleanTitle(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  return Array.from(s).slice(0, MEETING_TITLE_MAX).join("").trim() || null;
}

/** Distinct valid ids, in order, at most `MAX_PEOPLE`; null when `v` is not a list. */
function ids(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== "string" || !PEER_ID.test(x) || out.includes(x)) continue;
    out.push(x);
    if (out.length >= MAX_PEOPLE) break;
  }
  return out;
}

/** Meeting messages a client sends on the office socket; null for anything else. */
export function parseMeetingClientMessage(raw: unknown): MeetingClientMessage | null {
  // The size a type may have: the host's boards and answers are big (the room lets only the
  // host's socket send frames that size), chat lines middling, everything else small.
  const m = parse(raw, HOST_FRAME_MAX);
  if (!m || typeof m.t !== "string") return null;
  const size = (raw as string).length;
  if (AGENT_CLIENT_TYPES.has(m.t)) {
    const max = m.t === "board-put" || m.t === "agent-say" ? HOST_FRAME_MAX : m.t === "meeting-chat" || m.t === "agent-ask" || m.t === "agent-heard" ? MAX_CHAT_FRAME : MAX_CLIENT;
    return size <= max ? readAgentClient(m) : null;
  }
  if (NOTES_CLIENT_TYPES.has(m.t)) {
    const max = m.t === "meeting-notes" ? HOST_FRAME_MAX : m.t === "caption" ? MAX_CHAT_FRAME : MAX_CLIENT;
    return size <= max ? readNotesClient(m) : null;
  }
  if (size > MAX_CLIENT || !(m.t.startsWith("meeting-") || m.t === "screen-clear" || m.t === "screen-move")) return null;
  switch (m.t) {
    case "screen-clear": {
      const screen = screenNumber(m.screen);
      return screen ? { t: "screen-clear", screen } : null;
    }
    case "screen-move": {
      const from = screenNumber(m.from);
      const to = screenNumber(m.to);
      return from && to && from !== to ? { t: "screen-move", from, to } : null;
    }
    case "meeting-settings": {
      const out: MeetingSettingsMsg = { t: "meeting-settings" };
      if (typeof m.twoShares === "boolean") out.twoShares = m.twoShares;
      if (m.askPolicy === "everyone" || m.askPolicy === "host") out.askPolicy = m.askPolicy;
      if (typeof m.transcript === "boolean") out.transcript = m.transcript;
      if (typeof m.liveCaptions === "boolean") out.liveCaptions = m.liveCaptions;
      return Object.keys(out).length > 1 ? out : null;
    }
    case "meeting-start": {
      const title = cleanTitle(m.title);
      const invited = ids(m.invited);
      return title && invited ? { t: "meeting-start", title, invited } : null;
    }
    case "meeting-invite": {
      const list = ids(m.ids);
      return list && list.length > 0 ? { t: "meeting-invite", ids: list } : null;
    }
    case "meeting-ask-join":
      return { t: "meeting-ask-join" };
    case "meeting-let-in":
    case "meeting-host":
      return typeof m.id === "string" && PEER_ID.test(m.id) ? { t: m.t, id: m.id } : null;
    case "meeting-end":
      return m.now === true ? { t: "meeting-end", now: true } : { t: "meeting-end" };
    default:
      return null;
  }
}

function cleanView(v: unknown): MeetingView | null {
  if (!isObj(v)) return null;
  const title = cleanTitle(v.title);
  const invited = ids(v.invited);
  if (typeof v.id !== "string" || !MEETING_ID.test(v.id) || !title || typeof v.hostId !== "string" || !PEER_ID.test(v.hostId) || !invited || !isNum(v.startedAt) || !Array.isArray(v.present)) return null;
  const present: MeetingPresent[] = [];
  for (const p of v.present) {
    if (!isObj(p) || typeof p.id !== "string" || !PEER_ID.test(p.id) || !isNum(p.since)) continue;
    if (present.some((q) => q.id === p.id) || present.length >= MAX_PEOPLE) continue;
    const seat = Number.isInteger(p.seat) && (p.seat as number) > 0 && (p.seat as number) < MEETING_SEAT_COUNT ? (p.seat as number) : null;
    present.push({ id: p.id, seat, since: p.since });
  }
  return {
    id: v.id,
    title,
    hostId: v.hostId,
    invited,
    present,
    startedAt: v.startedAt,
    screens: cleanScreens(v.screens),
    twoShares: v.twoShares === true,
    agent: cleanAgentFace(v.agent),
    askPolicy: v.askPolicy === "host" ? "host" : "everyone",
    agenda: cleanAgenda(v.agenda),
    transcript: v.transcript === true,
    liveCaptions: v.liveCaptions === true,
    noCaptions: ids(v.noCaptions) ?? [],
    endingAt: isNum(v.endingAt) ? v.endingAt : null,
  };
}

/** One screen's content; anything unreadable is empty. */
function cleanScreen(c: unknown): ScreenContent {
  if (!isObj(c)) return { kind: "empty" };
  if (c.kind === "share" && typeof c.holder === "string" && PEER_ID.test(c.holder)) return { kind: "share", holder: c.holder };
  if (c.kind === "board" && typeof c.boardId === "string" && BOARD_ID.test(c.boardId)) {
    const title = cleanTitle(c.title) ?? "Board";
    return { kind: "board", boardId: c.boardId, title };
  }
  return { kind: "empty" };
}

/** Four screens (missing ones empty); a person shares onto one screen at most, the first kept. */
function cleanScreens(v: unknown): MeetingScreens {
  const list = Array.isArray(v) ? v : [];
  const out = emptyScreens();
  const holders = new Set<string>();
  for (let i = 0; i < 4; i++) {
    const c = cleanScreen(list[i]);
    if (c.kind === "share") {
      if (holders.has(c.holder)) continue;
      holders.add(c.holder);
    }
    out[i] = c;
  }
  return out;
}

/** Meeting messages from the server on the office socket; null for anything else. */
export function parseMeetingServerMessage(raw: unknown): MeetingServerMessage | null {
  const m = parse(raw);
  if (!m) return null;
  if (typeof m.t === "string" && AGENT_SERVER_TYPES.has(m.t)) return readAgentServer(m);
  if (typeof m.t === "string" && NOTES_SERVER_TYPES.has(m.t)) return readNotesServer(m);
  if (m.t === "meeting") {
    if (m.m === null) return { t: "meeting", m: null };
    const view = cleanView(m.m);
    return view ? { t: "meeting", m: view } : null;
  }
  if (m.t === "meeting-asked") {
    if (typeof m.id !== "string" || !PEER_ID.test(m.id) || typeof m.name !== "string") return null;
    const name = m.name.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 24);
    return name ? { t: "meeting-asked", id: m.id, name } : null;
  }
  return null;
}

// --- The rules, shared by the room and its tests ------------------------------------------------

/**
 * Who is present: the invited people inside the hall, by when they came in. Each keeps their seat
 * while they stay; a seat that frees up goes to whoever has stood longest; newcomers get the next
 * free seat in `SEAT_ORDER`, or stand when all 11 are taken.
 */
export function nextPresent(
  view: Pick<MeetingView, "invited" | "present">,
  inHall: ReadonlySet<string>,
  now: number,
): MeetingPresent[] {
  const invited = new Set(view.invited);
  const out = view.present.filter((p) => invited.has(p.id) && inHall.has(p.id)).map((p) => ({ ...p }));
  for (const p of out) if (p.seat === null) p.seat = freeSeat(out.map((q) => q.seat));
  for (const id of view.invited) {
    if (!inHall.has(id) || out.some((p) => p.id === id)) continue;
    out.push({ id, seat: freeSeat(out.map((p) => p.seat)), since: now });
  }
  return out;
}

/** The next host when `hostId` leaves the office: the present person in longest, else the invited person connected longest, else null. */
export function nextHost(view: Pick<MeetingView, "hostId" | "invited" | "present">, connected: ReadonlySet<string>): string | null {
  const present = view.present.filter((p) => p.id !== view.hostId && connected.has(p.id)).sort((a, b) => a.since - b.since);
  if (present.length) return present[0].id;
  return view.invited.find((id) => id !== view.hostId && connected.has(id)) ?? null;
}

/** Same present list (ids, seats and order). */
export const samePresent = (a: readonly MeetingPresent[], b: readonly MeetingPresent[]): boolean =>
  a.length === b.length && a.every((p, i) => p.id === b[i].id && p.seat === b[i].seat);

// --- Screens: the rules, shared by the room and its tests ----------------------------------------

/** How many shares may run at once. */
export const shareLimit = (v: Pick<MeetingView, "twoShares">): number => (v.twoShares ? 2 : 1);

/** The running shares: screen and holder, Screen 1 first. */
export const sharesOn = (screens: readonly ScreenContent[]): { screen: ScreenNumber; holder: string }[] =>
  screens.flatMap((c, i) => (c.kind === "share" ? [{ screen: SCREEN_NUMBERS[i], holder: c.holder }] : []));

/** The screen a person shares onto, or null. */
export const shareOf = (screens: readonly ScreenContent[], id: string | null): ScreenNumber | null =>
  id === null ? null : (sharesOn(screens).find((s) => s.holder === id)?.screen ?? null);

/** Where a claim lands: the screen named, or with none Screen 1, else the first screen with no share. */
export function claimTarget(screens: readonly ScreenContent[], screen?: ScreenNumber): ScreenNumber | null {
  if (screen) return screen;
  return SCREEN_NUMBERS.find((n) => screens[n - 1].kind !== "share") ?? null;
}

export type ClaimVerdict =
  | { ok: true; screen: ScreenNumber }
  /** `holder`: who is sharing (on that screen, or the share that uses up the limit). */
  | { ok: false; why: "absent" | "sharing" | "busy" | "limit"; holder: string | null; screen: ScreenNumber | null };

/**
 * Whether `from` may share onto `screen` (or the default screen): present in the meeting, not
 * sharing already, that screen holds no share, and fewer shares run than the limit.
 */
export function claimVerdict(view: Pick<MeetingView, "present" | "screens" | "twoShares">, from: string, screen?: ScreenNumber): ClaimVerdict {
  const target = claimTarget(view.screens, screen);
  const shares = sharesOn(view.screens);
  if (!view.present.some((p) => p.id === from)) return { ok: false, why: "absent", holder: null, screen: target };
  const mine = shares.find((s) => s.holder === from);
  if (mine) return { ok: false, why: "sharing", holder: from, screen: mine.screen };
  if (!target) return { ok: false, why: "busy", holder: shares[0]?.holder ?? null, screen: null };
  const there = view.screens[target - 1];
  if (there.kind === "share") return { ok: false, why: "busy", holder: there.holder, screen: target };
  if (shares.length >= shareLimit(view)) return { ok: false, why: "limit", holder: shares[0].holder, screen: shares[0].screen };
  return { ok: true, screen: target };
}

/**
 * The screens with what is pushed aside under each: a board a share went over waits there and
 * comes back when the share ends (the room keeps `under`; viewers only see `screens`).
 */
export type ScreenSlots = { screens: MeetingScreens; under: (BoardContent | null)[] };

export const emptySlots = (): ScreenSlots => ({ screens: emptyScreens(), under: [null, null, null, null] });

const copySlots = (s: ScreenSlots): ScreenSlots => ({ screens: [...s.screens] as MeetingScreens, under: [...s.under] });

/** A share goes up on screen `n`: a board there waits under it. */
export function putShare(s: ScreenSlots, n: ScreenNumber, holder: string): ScreenSlots {
  const out = copySlots(s);
  const was = out.screens[n - 1];
  if (was.kind === "board") out.under[n - 1] = was;
  out.screens[n - 1] = { kind: "share", holder };
  return out;
}

/** The share on screen `n` ends: what waited under it comes back, else the screen is empty. */
export function endShare(s: ScreenSlots, n: ScreenNumber): ScreenSlots {
  const out = copySlots(s);
  if (out.screens[n - 1].kind !== "share") return s;
  out.screens[n - 1] = out.under[n - 1] ?? { kind: "empty" };
  out.under[n - 1] = null;
  return out;
}

/**
 * The agent puts a board up on screen `n` (spec meeting-agent): over an empty screen or the
 * board it had there; on a screen with a share it waits under the share (replacing a board that
 * waited there), so a share is never knocked off by the agent.
 */
export function putBoard(s: ScreenSlots, n: ScreenNumber, board: BoardContent): ScreenSlots {
  const out = copySlots(s);
  if (out.screens[n - 1].kind === "share") out.under[n - 1] = board;
  else out.screens[n - 1] = board;
  return out;
}

/** The agent takes its board on screen `n` down: the one showing, else the one waiting under a share. */
export function takeBoard(s: ScreenSlots, n: ScreenNumber): ScreenSlots {
  const out = copySlots(s);
  if (out.screens[n - 1].kind === "board") out.screens[n - 1] = { kind: "empty" };
  else if (out.under[n - 1]) out.under[n - 1] = null;
  else return s;
  return out;
}

/** Every board id on a screen or waiting under a share. */
export const liveBoardIds = (s: ScreenSlots): Set<string> =>
  new Set([...s.screens, ...s.under].flatMap((c) => (c && c.kind === "board" ? [c.boardId] : [])));

/** The host clears screen `n`: a share ends (as above), a board is removed. */
export function clearScreen(s: ScreenSlots, n: ScreenNumber): ScreenSlots {
  const c = s.screens[n - 1];
  if (c.kind === "share") return endShare(s, n);
  if (c.kind === "empty") return s;
  const out = copySlots(s);
  out.screens[n - 1] = { kind: "empty" };
  return out;
}

/** The host moves what screen `from` shows to `to`, swapping the two (what waits under each moves with it). */
export function moveScreen(s: ScreenSlots, from: ScreenNumber, to: ScreenNumber): ScreenSlots {
  if (from === to) return s;
  const out = copySlots(s);
  [out.screens[from - 1], out.screens[to - 1]] = [out.screens[to - 1], out.screens[from - 1]];
  [out.under[from - 1], out.under[to - 1]] = [out.under[to - 1], out.under[from - 1]];
  return out;
}

/** Shares by people no longer present end (they left the hall, the meeting or the office). */
export function dropAbsentShares(s: ScreenSlots, present: ReadonlySet<string>): ScreenSlots {
  let out = s;
  for (const { screen, holder } of sharesOn(s.screens)) if (!present.has(holder)) out = endShare(out, screen);
  return out;
}

/** Same content on every screen. */
export const sameScreens = (a: readonly ScreenContent[], b: readonly ScreenContent[]): boolean => JSON.stringify(a) === JSON.stringify(b);
