// The bridge (spec meeting-agent), on the host's page only: the one place the office room and the
// host's backend meet, so guests never reach anyone's backend.
//
//   room `agent-asked`               -> POST /meetings/{id}/asks, then `ask-status` queued or working
//   room chat lines (people's)       -> POST /meetings/{id}/chat (the agent's context)
//   the meeting view changes         -> PUT  /meetings/{id}/room (names here, what each screen shows)
//   /ws meeting.agent.state          -> room `agent-state`
//   /ws meeting.agent.answer         -> room `agent-say` and `ask-status` answered (the next queued ask: working)
//   /ws meeting.board.put / .clear   -> room `board-put` / `board-clear`
//
// meeting-notes:
//   room `caption-line`              -> POST /meetings/{id}/captions (the record's transcript)
//   the agent in, captions ready     -> room `meeting-settings { transcript }` ("Transcript on")
//   the room waits for notes         -> POST /meetings/{id}/end (the notes turn), then room
//                                       `meeting-notes` (or `meeting-end { now }` without them)
//
// The agent works for its host: when this page stops hosting (the role moved on, or the meeting
// ended) its agent leaves and the backend's meeting session ends. A record left open by a page that
// closed is ended the next time this page sees its backend.
//
// Pure helpers are exported for the tests; `startAgentBridge` wires the rest once.

import { BOARD_HTML_MAX, HOST_FRAME_MAX, type MeetingView, type ScreenContent, type ScreenNumber, screenNumber, utf8Bytes } from "../../shared/net";
import type { HubEvent } from "../hub/contract";
import { hubStore } from "../hub/hubStore";
import { peers, presence, savedName } from "../multiplayer/session";
import { agentRoom } from "./agentStore";
import { askListeners, captionListeners, meetingApi } from "./meetingApi";
import { notesStore } from "./notesStore";
import { meetingBackend } from "./meetingBackend";
import { meetingStore } from "./meetingStore";

/**
 * Where the meeting session's state words go. The agent's voice (agentVoiceHost.ts) takes them
 * over when it starts, so "Speaking" and the session's words never fight (meeting-agent-voice).
 */
let wordsSink: (words: string, busy: boolean) => void = (words) => meetingApi.agentState(words);
export function setSessionWordsSink(sink: (words: string, busy: boolean) => void): void {
  wordsSink = sink;
}

/** What a screen shows, in words for the agent. */
export function screenWords(c: ScreenContent, nameOf: (id: string) => string): string {
  if (c.kind === "share") return `${nameOf(c.holder)}'s shared screen`;
  if (c.kind === "board") return `Board: ${c.title}`;
  return "Empty";
}

/** The room as the agent is told it: present people's names and what each screen shows. */
export function roomFor(view: MeetingView, nameOf: (id: string) => string): { people: { id: string; name: string }[]; screens: string[]; hostId: string } {
  return { people: view.present.map((p) => ({ id: p.id, name: nameOf(p.id) })), screens: view.screens.map((c) => screenWords(c, nameOf)), hostId: view.hostId };
}

/**
 * Asks waiting for an answer, in order: the backend answers one at a time, so the first is the one
 * being worked on. Ids are the room's (its chat line's), mapped from the backend's.
 */
export class AskLine {
  private order: { room: string; backend: string | null }[] = [];
  add(room: string): void {
    this.order.push({ room, backend: null });
  }
  link(room: string, backend: string): void {
    const a = this.order.find((x) => x.room === room);
    if (a) a.backend = backend;
  }
  drop(room: string): void {
    this.order = this.order.filter((x) => x.room !== room);
  }
  /** The room's id of the backend's ask, and the ask that is now first in line (if any changed). */
  answered(backend: string): { room: string | null; next: string | null } {
    const i = this.order.findIndex((x) => x.backend === backend);
    if (i < 0) return { room: null, next: null };
    const [done] = this.order.splice(i, 1);
    return { room: done.room, next: i === 0 ? (this.order[0]?.room ?? null) : null };
  }
  get size(): number {
    return this.order.length;
  }
  clear(): void {
    this.order = [];
  }
}

/** A board event as the room's `board-put` payload, or a reason it cannot go. */
export function boardPayload(e: Extract<HubEvent, { type: "meeting.board.put" }>): { ok: true; screen: ScreenNumber } | { ok: false; why: string } {
  const screen = screenNumber(e.screen);
  if (!screen) return { ok: false, why: "no such screen" };
  const bytes = utf8Bytes(e.html);
  if (bytes > BOARD_HTML_MAX) return { ok: false, why: `the board is ${Math.ceil(bytes / 1024)} KB` };
  return { ok: true, screen };
}

// --- Wiring ----------------------------------------------------------------------------------

let started = false;
const asks = new AskLine();
/** The meeting this page hosts with its backend's record open, and what the room was last told. */
let hosting: string | null = null;
let roomSent = "";
let roomTimer: ReturnType<typeof setTimeout> | null = null;
let swept = false;
/** meeting-notes: the transcript setting last sent, and the meeting whose notes are being written. */
let transcriptSent: { id: string; on: boolean } | null = null;
let endingFor: string | null = null;

const me = (): string | null => presence.get().selfId;
const nameOf = (id: string): string => (id === me() ? savedName() || "Host" : (presence.get().people.find((p) => p.id === id)?.name ?? peers.get(id)?.name ?? "Someone"));

function amHost(view: MeetingView | null): view is MeetingView {
  return !!view && !!me() && view.hostId === me();
}

/** This page stops hosting meeting `id`: its agent leaves the room and its record ends. */
function stopHosting(id: string, stillRunning: boolean): void {
  hosting = null;
  roomSent = "";
  asks.clear();
  if (stillRunning) void meetingBackend.remove().catch(() => undefined);
  void meetingBackend.end(id);
}

function onView(): void {
  const view = meetingStore.get().view;
  if (hosting && (!view || view.id !== hosting || !amHost(view))) stopHosting(hosting, !!view && view.id === hosting);
  if (!amHost(view)) return;
  if (hubStore.get().status.source !== "backend") return;
  if (view.endingAt !== null) return endWithNotes(view);
  if (hosting !== view.id) {
    hosting = view.id;
    void meetingBackend.open(view.id, view.title).then((rec) => {
      // A page that reloads mid-meeting finds its agent still in the record: the room keeps its face.
      if (rec?.agentId && !meetingStore.get().view?.agent) void meetingBackend.remove().catch(() => undefined);
    });
    sweepOld(view.id);
  }
  syncTranscript(view);
  // The room for the agent: sent once it settles, and only when it changed.
  if (roomTimer) clearTimeout(roomTimer);
  roomTimer = setTimeout(() => {
    roomTimer = null;
    const v = meetingStore.get().view;
    if (!amHost(v) || v.id !== hosting) return;
    const room = roomFor(v, nameOf);
    const key = JSON.stringify(room);
    if (key === roomSent) return;
    roomSent = key;
    meetingBackend.room(v.id, room).catch((error) => console.warn("[meeting] could not tell the agent who is here", error));
  }, 400);
}

/** "Transcript on" while the agent is in and the backend can caption (meeting-notes). */
function syncTranscript(view: MeetingView): void {
  const rec = meetingBackend.get().record;
  const want = !!view.agent && hosting === view.id && rec?.id === view.id && rec.captions?.ready === true;
  if (view.transcript === want) {
    transcriptSent = null;
    return;
  }
  if (transcriptSent?.id === view.id && transcriptSent.on === want) return;
  transcriptSent = { id: view.id, on: want };
  meetingApi.setTranscript(want);
}

/** The host ended a meeting its agent is in: the backend writes the notes, then the room shares them. */
function endWithNotes(view: MeetingView): void {
  if (endingFor === view.id || hosting !== view.id) return;
  endingFor = view.id;
  const title = view.title;
  void meetingBackend.end(view.id).then((rec) => {
    notesStore.set({ record: rec });
    const still = meetingStore.get().view;
    if (!still || still.id !== view.id) return;
    if (rec?.notes?.markdown) meetingApi.notes(title, rec.notes.markdown);
    else meetingApi.endNow();
  });
}

/** Records this backend left open (a page closed mid-meeting) end once, a moment after joining. */
function sweepOld(current: string): void {
  if (swept) return;
  swept = true;
  setTimeout(async () => {
    try {
      const list = await meetingBackend.list();
      for (const raw of Array.isArray(list) ? list : []) {
        const r = raw as { id?: unknown; endedAt?: unknown };
        if (typeof r.id === "string" && r.id !== current && (r.endedAt === null || r.endedAt === undefined)) await meetingBackend.end(r.id);
      }
    } catch {
      // An older backend: nothing to sweep.
    }
  }, 3000);
}

async function onAsk(ask: { askId: string; from: string; name: string; text: string }): Promise<void> {
  const view = meetingStore.get().view;
  if (!amHost(view) || hosting !== view.id) return;
  asks.add(ask.askId);
  try {
    const out = await meetingBackend.ask(view.id, { from: ask.from, name: ask.name, text: ask.text });
    if (typeof out?.askId === "string") asks.link(ask.askId, out.askId);
    meetingApi.askStatus(ask.askId, out?.queued === true ? "queued" : "working");
  } catch (error) {
    asks.drop(ask.askId);
    meetingApi.askStatus(ask.askId, "failed");
    const agent = view.agent?.name ?? "The agent";
    meetingApi.agentSay(`${agent} could not take that ask: ${error instanceof Error ? error.message : "the host's app did not answer"}.`, ask.askId);
  }
}

function onEvent(e: HubEvent): void {
  const view = meetingStore.get().view;
  if (!amHost(view) || !("meetingId" in e) || e.meetingId !== view.id) return;
  switch (e.type) {
    case "meeting.agent.state":
      // Through the voice (meeting-agent-voice), so "Speaking" and the session's words never fight.
      if (view.agent) wordsSink(e.words, e.busy);
      // meeting-notes: once the session is up, the record says whether it can see images.
      if (!e.busy && e.words === "Ready" && meetingBackend.get().record?.canSee == null) void meetingBackend.reload();
      return;
    case "meeting.agent.answer": {
      const { room, next } = asks.answered(e.askId);
      if (e.text.trim()) meetingApi.agentSay(e.text, room ?? "");
      if (room) meetingApi.askStatus(room, "answered");
      if (next) meetingApi.askStatus(next, "working");
      return;
    }
    case "meeting.board.put": {
      const check = boardPayload(e);
      if (!check.ok) {
        console.warn("[meeting] a board was not sent:", check.why);
        return;
      }
      const board = { screen: check.screen, boardId: e.boardId, title: e.title, html: e.html, picture: { ...e.picture, kind: e.kind } };
      if (JSON.stringify(board).length + 32 > HOST_FRAME_MAX) {
        agentRoom.set({ note: `"${e.title}" is too big to send to the room.` });
        return;
      }
      meetingApi.putBoard(board);
      return;
    }
    case "meeting.board.clear": {
      const screen = screenNumber(e.screen);
      if (screen) meetingApi.clearBoard(screen);
      return;
    }
  }
}

/** People's chat lines go to the agent's context (asks go through `onAsk`). */
let chatSeen = 0;
function onChat(): void {
  const s = agentRoom.get();
  const view = meetingStore.get().view;
  if (!amHost(view) || hosting !== view.id) {
    chatSeen = s.chat.length;
    return;
  }
  const fresh = s.chat.slice(Math.min(chatSeen, s.chat.length));
  chatSeen = s.chat.length;
  for (const line of fresh) {
    if (line.kind !== "say") continue;
    meetingBackend.chat(view.id, { from: line.from, name: line.name, text: line.text }).catch(() => undefined);
  }
}

/** Wires the bridge. Safe to call more than once; it does nothing on a page that never hosts. */
export function startAgentBridge(): void {
  if (started) return;
  started = true;
  meetingStore.subscribe(onView);
  hubStore.subscribe(onView);
  presence.subscribe(onView);
  askListeners.add((a) => void onAsk(a));
  hubStore.onEvent(onEvent);
  agentRoom.subscribe(onChat);
  meetingBackend.subscribe(onView);
  // meeting-notes: each caption line the room passed back goes into the record.
  captionListeners.add((line) => {
    const view = meetingStore.get().view;
    if (!amHost(view) || hosting !== view.id) return;
    meetingBackend.caption(view.id, line).catch(() => undefined);
  });
  onView();
}
