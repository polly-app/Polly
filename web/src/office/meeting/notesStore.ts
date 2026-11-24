// Captions and notes as this person sees them (spec meeting-notes): the caption lines the room
// sent (the host's always, everyone's with live captions on), the notes that came at the end (kept
// after the meeting ends, until closed), whether my own captions are stopped, and for the host the
// ended record (its action items and their tasks). Written by meetingApi.ts and agentBridge.ts;
// read with `useNotes`.

import { useSyncExternalStore } from "react";
import type { Caption } from "../../shared/net";
import type { MeetingRecord } from "./meetingBackend";

/** `people`: who was present at the end (a guest's copy has no record); `startedAt` in ms. */
export type ReceivedNotes = { meetingId: string; title: string; markdown: string; by: string; at: number; people: string[]; startedAt: number };

export type NotesState = {
  /** The meeting the captions belong to. */
  meetingId: string | null;
  captions: Caption[];
  /** Notes from the meeting that just ended, shown until closed. */
  notes: ReceivedNotes | null;
  /** I was present when the host ended it: the notes card waits for them. */
  waitingFor: { meetingId: string; title: string; agent: string; since: number; people: string[]; startedAt: number } | null;
  /** Host: the ended record from its backend (action items, the notes space). */
  record: MeetingRecord | null;
  /** The card is folded to a small bar (people keep walking around while it waits). */
  folded: boolean;
};

const KEEP = 60;
export const NOTES_START: NotesState = { meetingId: null, captions: [], notes: null, waitingFor: null, record: null, folded: false };

let state = NOTES_START;
const listeners = new Set<() => void>();

export const notesStore = {
  get: (): NotesState => state,
  set(patch: Partial<NotesState>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  reset() {
    state = NOTES_START;
    listeners.forEach((l) => l());
  },
};

export const useNotes = (): NotesState => useSyncExternalStore(notesStore.subscribe, notesStore.get);

/** A caption line in, for meeting `id`: a new meeting starts the list again. */
export function addCaption(s: NotesState, id: string, line: Caption): NotesState {
  const captions = s.meetingId === id ? s.captions : [];
  return { ...s, meetingId: id, captions: [...captions, line].slice(-KEEP) };
}

/** The last lines to show as live captions: those of the last `ms`, at most `n`. */
export function liveLines(captions: readonly Caption[], now: number, ms = 9000, n = 2): Caption[] {
  return captions.filter((c) => now - c.at <= ms || now - c.at < 0).slice(-n);
}
