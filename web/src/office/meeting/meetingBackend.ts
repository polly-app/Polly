// The host's meeting record on the host's own backend (spec meeting-agent): the brief, the context
// the host attached, the agent, its settings. Only the host's page calls these, through the
// tablet's source (`hubStore.request`), so guests never reach anyone's backend. Module state with
// listeners, read with `useMeetingRecord`.

import { useSyncExternalStore } from "react";
import { hubStore } from "../hub/hubStore";

export type AttachmentKind = "space" | "memory" | "files" | "app";
export type Attachment = { id: string; kind: AttachmentKind; ref: string; label: string; detail: string };
export type ContextOption = { ref: string; label: string; detail?: string; linked?: boolean };
export type ContextOptions = { spaces: ContextOption[]; memory: ContextOption[]; apps: ContextOption[]; folders: ContextOption[] };
export type AskPolicyWire = "everyone" | "host";

/** meeting-notes: an action item of the notes, and whether it became a task. */
export type ActionItem = { n: number; owner: string; text: string; due: string; done: boolean; taskAgentId: string | null; taskAgentName: string; taskAt: number | null };
export type NotesWire = { markdown: string; spaceId: string | null; at: number; source: "agent" | "draft" | "record"; by: string; summary: string; decisions: string[]; actions: ActionItem[] };
export type RecordLine = { from: string; name: string; text: string; at: number; voice: boolean; askId: string | null };
export type RecordCaption = { speaker: string; name: string; text: string; at: number };
export type RecordBoard = { screen: number; boardId: string; title: string; kind: string | null; at: number };

export type MeetingRecord = {
  id: string;
  title: string;
  goal: string;
  agenda: string[];
  agentId: string | null;
  agentName: string;
  allowChanges: boolean;
  askPolicy: AskPolicyWire;
  attachments: Attachment[];
  notesDraft: string;
  startedAt: number;
  endedAt: number | null;
  // meeting-notes
  captions: { ready: boolean; why: string } | null;
  /** The meeting session's harness takes images (Show the agent this screen); null until it started. */
  canSee: boolean | null;
  came: { id: string; name: string }[];
  transcript: RecordCaption[];
  chat: RecordLine[];
  boardLog: RecordBoard[];
  notes: NotesWire | null;
};

/** A past meeting in the list (`GET /meetings?past=1`). */
export type PastMeeting = { id: string; title: string; startedAt: number; endedAt: number; agentName: string; people: string[]; notesSpaceId: string | null; summary: string; actions: number; decisions: number; captions: number };

type State = {
  /** The meeting the record is for (the room's id). */
  id: string | null;
  record: MeetingRecord | null;
  options: ContextOptions | null;
  /** A line for the brief's foot when a call failed, or null. */
  error: string | null;
  /** A call is on its way (the agent is being brought, context attached). */
  busy: string | null;
};

const EMPTY: State = { id: null, record: null, options: null, error: null, busy: null };
let state: State = EMPTY;
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
const KINDS: readonly AttachmentKind[] = ["space", "memory", "files", "app"];

/** A record from the backend's wire, tolerant of fields an older backend leaves out. */
export function readRecord(raw: unknown): MeetingRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string") return null;
  const attachments: Attachment[] = [];
  for (const a of Array.isArray(r.attachments) ? r.attachments : []) {
    const x = a as Record<string, unknown>;
    if (!x || typeof x.id !== "string" || !KINDS.includes(x.kind as AttachmentKind)) continue;
    attachments.push({ id: x.id, kind: x.kind as AttachmentKind, ref: str(x.ref), label: str(x.label, str(x.ref)), detail: str(x.detail) });
  }
  return {
    id: r.id,
    title: str(r.title),
    goal: str(r.goal),
    agenda: Array.isArray(r.agenda) ? r.agenda.filter((x): x is string => typeof x === "string") : [],
    agentId: typeof r.agentId === "string" && r.agentId ? r.agentId : null,
    agentName: str(r.agentName),
    allowChanges: r.allowChanges === true,
    askPolicy: r.askPolicy === "host" ? "host" : "everyone",
    attachments,
    notesDraft: str(r.notesDraft),
    startedAt: typeof r.startedAt === "number" ? r.startedAt : 0,
    endedAt: typeof r.endedAt === "number" ? r.endedAt : null,
    ...readNotesParts(r),
  };
}

const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);

function readNotes(v: unknown): NotesWire | null {
  if (!v || typeof v !== "object") return null;
  const n = v as Record<string, unknown>;
  if (typeof n.markdown !== "string") return null;
  return {
    markdown: n.markdown,
    spaceId: typeof n.spaceId === "string" ? n.spaceId : null,
    at: num(n.at),
    source: n.source === "draft" || n.source === "record" ? n.source : "agent",
    by: str(n.by),
    summary: str(n.summary),
    decisions: Array.isArray(n.decisions) ? n.decisions.filter((x): x is string => typeof x === "string") : [],
    actions: list(n.actions).map((a) => ({
      n: num(a.n),
      owner: str(a.owner),
      text: str(a.text),
      due: str(a.due),
      done: a.done === true,
      taskAgentId: typeof a.taskAgentId === "string" ? a.taskAgentId : null,
      taskAgentName: str(a.taskAgentName),
      taskAt: typeof a.taskAt === "number" ? a.taskAt : null,
    })),
  };
}

/** The meeting-notes parts of a record (an older backend leaves them out). */
function readNotesParts(r: Record<string, unknown>) {
  const c = r.captions && typeof r.captions === "object" ? (r.captions as Record<string, unknown>) : null;
  return {
    captions: c ? { ready: c.ready === true, why: str(c.why) } : null,
    canSee: typeof r.canSee === "boolean" ? r.canSee : null,
    came: list(r.came).map((p) => ({ id: str(p.id), name: str(p.name) })),
    transcript: list(r.transcript).map((c) => ({ speaker: str(c.speaker), name: str(c.name), text: str(c.text), at: num(c.at) })),
    chat: list(r.chat).map((c) => ({ from: str(c.from), name: str(c.name), text: str(c.text), at: num(c.at), voice: c.voice === true, askId: typeof c.askId === "string" ? c.askId : null })),
    boardLog: list(r.boardLog).map((b) => ({ screen: num(b.screen), boardId: str(b.boardId), title: str(b.title), kind: typeof b.kind === "string" ? b.kind : null, at: num(b.at) })),
    notes: readNotes(r.notes),
  };
}

export function readPast(raw: unknown): PastMeeting[] {
  return list(raw)
    .filter((r) => typeof r.id === "string" && typeof r.endedAt === "number")
    .map((r) => ({
      id: r.id as string,
      title: str(r.title, "Untitled meeting") || "Untitled meeting",
      startedAt: num(r.startedAt),
      endedAt: num(r.endedAt),
      agentName: str(r.agentName),
      people: Array.isArray(r.people) ? r.people.filter((x): x is string => typeof x === "string") : [],
      notesSpaceId: typeof r.notesSpaceId === "string" ? r.notesSpaceId : null,
      summary: str(r.summary),
      actions: num(r.actions),
      decisions: num(r.decisions),
      captions: num(r.captions),
    }));
}

function readOptions(raw: unknown): ContextOptions {
  const r = (raw ?? {}) as Record<string, unknown>;
  const list = (v: unknown): ContextOption[] =>
    (Array.isArray(v) ? v : []).flatMap((o) => {
      const x = o as Record<string, unknown>;
      return x && typeof x.ref === "string" ? [{ ref: x.ref, label: str(x.label, x.ref), detail: str(x.detail), linked: x.linked === true }] : [];
    });
  return { spaces: list(r.spaces), memory: list(r.memory), apps: list(r.apps), folders: list(r.folders) };
}

/** True when this page has a backend of its own (the Mac app, or a local backend in development). */
export const hasBackend = (): boolean => hubStore.get().status.source === "backend";

const path = (id: string, rest = "") => `/meetings/${encodeURIComponent(id)}${rest}`;

async function call(method: string, p: string, body?: unknown, busy?: string): Promise<MeetingRecord | null> {
  if (busy) set({ busy });
  try {
    const out = readRecord(await hubStore.request<unknown>(method, p, body));
    if (out && out.id === state.id) set({ record: out, error: null });
    return out;
  } catch (error) {
    set({ error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    if (busy) set({ busy: null });
  }
}

let opening: string | null = null;

export const meetingBackend = {
  get: (): State => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Opens (or finds) the record for the room's meeting `id`. Once per meeting. */
  async open(id: string, title: string): Promise<MeetingRecord | null> {
    if (!hasBackend()) return null;
    if (state.id === id && (state.record || opening === id)) return state.record;
    opening = id;
    set({ ...EMPTY, id });
    try {
      const rec = await call("POST", "/meetings", { id, title });
      void meetingBackend.loadOptions();
      return rec;
    } catch {
      return null;
    } finally {
      if (opening === id) opening = null;
    }
  },
  async loadOptions(): Promise<void> {
    if (!state.id) return;
    try {
      set({ options: readOptions(await hubStore.request<unknown>("GET", path(state.id, "/context-options"))) });
    } catch (error) {
      console.warn("[meeting] could not load context options", error);
    }
  },
  setBrief: (brief: { title?: string; goal?: string; agenda?: string[] }) => (state.id ? call("PUT", path(state.id, "/brief"), brief) : Promise.resolve(null)),
  attach: (kind: AttachmentKind, ref: string, label?: string) => (state.id ? call("POST", path(state.id, "/attachments"), { kind, ref, label }, `attach:${kind}:${ref}`) : Promise.resolve(null)),
  detach: (attachmentId: string) => (state.id ? call("DELETE", path(state.id, `/attachments/${encodeURIComponent(attachmentId)}`)) : Promise.resolve(null)),
  bring: (agentId: string) => (state.id ? call("POST", path(state.id, "/agent"), { agentId }, `agent:${agentId}`) : Promise.resolve(null)),
  remove: () => (state.id ? call("DELETE", path(state.id, "/agent"), undefined, "agent:remove") : Promise.resolve(null)),
  settings: (s: { allowChanges?: boolean; askPolicy?: AskPolicyWire }) => (state.id ? call("PUT", path(state.id, "/settings"), s) : Promise.resolve(null)),
  /** Ends the record (and its session) for meeting `id`; with an agent in, after its notes (up to 60 s). */
  async end(id: string): Promise<MeetingRecord | null> {
    let out: MeetingRecord | null = null;
    try {
      out = readRecord(await hubStore.request<unknown>("POST", path(id, "/end")));
    } catch (error) {
      console.warn("[meeting] could not end the record", error);
    }
    if (state.id === id) set(EMPTY);
    return out;
  },
  // meeting-notes: the host's caption lines into the record, and the record after the meeting.
  caption: (id: string, line: { speaker: string; name: string; text: string; at: number }) => hubStore.request("POST", path(id, "/captions"), line),
  past: async (): Promise<PastMeeting[]> => readPast(await hubStore.request<unknown>("GET", "/meetings?past=1")),
  record: async (id: string): Promise<MeetingRecord | null> => readRecord(await hubStore.request<unknown>("GET", path(id))),
  board: async (id: string, boardId: string): Promise<string> => {
    const out = await hubStore.request<{ html?: unknown }>("GET", path(id, `/boards/${encodeURIComponent(boardId)}`));
    return typeof out?.html === "string" ? out.html : "";
  },
  deleteRecord: (id: string) => hubStore.request("DELETE", path(id)),
  task: async (id: string, n: number, agentId: string): Promise<MeetingRecord | null> => readRecord(await hubStore.request<unknown>("POST", path(id, `/actions/${n}/task`), { agentId })),
  still: (id: string, still: { screen: number; image: string; mime: string; shows: string; from: string; name: string }) => hubStore.request<{ askId?: unknown }>("POST", path(id, "/still"), still),
  /** Asks, chat lines and the room's state go straight through: the bridge's. */
  ask: (id: string, ask: { from: string; name: string; text: string }) => hubStore.request<{ askId?: unknown; queued?: unknown; position?: unknown }>("POST", path(id, "/asks"), ask),
  chat: (id: string, line: { from: string; name: string; text: string }) => hubStore.request("POST", path(id, "/chat"), line),
  room: (id: string, room: { people: { id: string; name: string }[]; screens: string[]; hostId: string }) => hubStore.request("PUT", path(id, "/room"), room),
  list: () => hubStore.request<unknown[]>("GET", "/meetings"),
  /** The record again (what the session can do is known once it started). */
  reload: () => (state.id ? call("GET", path(state.id)).catch(() => null) : Promise.resolve(null)),
  clearError: () => set({ error: null }),
  /** Tests. */
  reset: () => set(EMPTY),
};

export const useMeetingRecord = (): State => useSyncExternalStore(meetingBackend.subscribe, meetingBackend.get);
