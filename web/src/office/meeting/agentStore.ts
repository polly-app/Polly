// The meeting agent as this person sees it (spec meeting-agent): the meeting chat, where each ask
// stands, the boards the room sent (by id, kept while the meeting lasts, so a board that waited
// under a share shows at once when the share ends), the host's suggested-context notes, and the
// chat panel's own state. Written by meetingApi.ts (room messages) and the panel; read with
// `useAgentRoom`. The meeting's view (with the agent's face) stays in meetingStore.

import { useSyncExternalStore } from "react";
import type { AskStatus, BoardPayload, ChatLine } from "../../shared/net";
import { CHAT_KEEP } from "../../shared/net";

export type Suggestion = { from: string; name: string; note: string; at: number };

export type AgentRoomState = {
  /** The meeting these belong to; anything else is dropped when it changes. */
  meetingId: string | null;
  chat: ChatLine[];
  status: Readonly<Record<string, AskStatus>>;
  boards: ReadonlyMap<string, BoardPayload>;
  /** Host only: notes from guests. */
  suggestions: Suggestion[];
  /** Lines that came in while the chat was closed. */
  unread: number;
  /** The panel's Chat tab is open (or the panel's People tab). */
  tab: "people" | "chat" | "screens" | "transcript";
  /** The room's last refusal to me ("Only Maya can ask Ava…"), or null. */
  note: string | null;
  /** Who holds the agent floor (talks to the agent out loud now), or null (spec meeting-agent-voice). */
  floor: string | null;
  /** When this page saw the floor change hands (the room's clock may differ), for the hold's countdown. */
  floorAt: number;
};

const BOARDS_KEPT = 16;

/** The window event that opens the chat with its box in focus (Enter in the meeting, seatKeys.ts). */
export const FOCUS_CHAT = "polly:meeting-chat";

export const AGENT_ROOM_START: AgentRoomState = { meetingId: null, chat: [], status: {}, boards: new Map(), suggestions: [], unread: 0, tab: "people", note: null, floor: null, floorAt: 0 };

let state = AGENT_ROOM_START;
const listeners = new Set<() => void>();

export const agentRoom = {
  get: (): AgentRoomState => state,
  set(patch: Partial<AgentRoomState>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  reset() {
    state = AGENT_ROOM_START;
    listeners.forEach((l) => l());
  },
};

export const useAgentRoom = (): AgentRoomState => useSyncExternalStore(agentRoom.subscribe, agentRoom.get);

/** A new meeting (or none) starts from nothing; the same meeting keeps what it has. */
export function forMeeting(s: AgentRoomState, meetingId: string | null): AgentRoomState {
  if (s.meetingId === meetingId) return s;
  return { ...AGENT_ROOM_START, meetingId, tab: s.tab };
}

/** A chat line in, once (a resent log keeps the lines in order and does not count them again). */
export function addLine(s: AgentRoomState, line: ChatLine, mine: boolean): AgentRoomState {
  if (s.chat.some((l) => l.id === line.id)) return s;
  const chat = [...s.chat, line].slice(-CHAT_KEEP);
  const unread = s.tab === "chat" || mine ? s.unread : s.unread + 1;
  return { ...s, chat, unread };
}

/** The room's log for a joiner: it replaces what I have (the room's is the whole of it). */
export const setLog = (s: AgentRoomState, lines: ChatLine[]): AgentRoomState => ({ ...s, chat: lines.slice(-CHAT_KEEP), unread: 0 });

export const setStatus = (s: AgentRoomState, askId: string, status: AskStatus): AgentRoomState => ({ ...s, status: { ...s.status, [askId]: status } });

/** A board in: newest last, the oldest dropped past `BOARDS_KEPT`. */
export function addBoard(s: AgentRoomState, board: BoardPayload): AgentRoomState {
  const boards = new Map(s.boards);
  boards.delete(board.boardId);
  boards.set(board.boardId, board);
  while (boards.size > BOARDS_KEPT) boards.delete(boards.keys().next().value as string);
  return { ...s, boards };
}

/** The words an ask's line shows beside it: "Queued", "Answering", or nothing once answered. */
export function askWords(status: AskStatus | undefined): string | null {
  if (status === "queued") return "Queued";
  if (status === "working") return "Answering";
  if (status === "failed") return "Not answered";
  return null;
}
