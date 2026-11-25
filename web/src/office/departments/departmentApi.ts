// How the page talks to the department kit's backend: plain HTTP, plus the shared `/ws` stream.
// Pictures are fetched with the token header and shown from blob URLs (an <img> cannot send the
// header, and a token in a URL would end up in the server's log).

import { api, type BackendInfo, openSocket } from "../agents/backend";
import type { Department, DepartmentsSnapshot, Format, Item, ItemKind, Job, Marks, Note, NoteEdit, RenderReport } from "./types";

export type JobOptions = { workKind?: ItemKind; format?: Format };
/** `still`: a picture of the moment the page took itself (a game's screenshot, a data URL); without
 * it the backend makes the still. */
export type NewNote = {
  text: string;
  at: number | null;
  /** The end of a stretch marked on the timeline. */
  to?: number | null;
  x: number;
  y: number;
  /** A PNG data URL of the frame (a game's picture, or the frame with a drawing on it). */
  still?: string;
  /** The element picked with Select. */
  element?: string | null;
  marks?: Marks;
  edit?: NoteEdit | null;
};
/** A part of an item's files: the main file, its cover still, a note's still. */
/** A file of an item: the piece, its cover still, a note's still, a video's WebM copy and captions, or a poster's PDF. */
export type FilePart = "main" | "cover" | "webm" | "pdf" | "captions" | `still:${string}`;

export interface DepartmentApi {
  snapshot(): Promise<DepartmentsSnapshot>;
  place(kindId: string, plotId: string): Promise<Department>;
  remove(deptId: string): Promise<void>;
  setTeamsWithoutAsking(deptId: string, on: boolean): Promise<Department>;
  newJob(deptId: string, brief: string, count: number, options?: JobOptions): Promise<Job>;
  finish(jobId: string): Promise<Job>;
  answer(jobId: string, allow: boolean): Promise<Job>;
  approve(itemId: string): Promise<Item>;
  comment(itemId: string, text: string): Promise<Item>;
  redo(itemId: string): Promise<Item>;
  retry(itemId: string): Promise<Item>;
  /** The item's file as a blob URL. The caller revokes it. */
  file(itemId: string, part?: FilePart): Promise<string>;
  /** The item's render report, or null when it has none. */
  report(itemId: string): Promise<RenderReport | null>;
  /** A short-lived address for a sandboxed frame (a game): it carries no token. */
  signed(itemId: string): Promise<string>;
  addNote(itemId: string, note: NewNote): Promise<Note>;
  /** New words for a note not yet sent back. */
  changeNote(itemId: string, noteId: string, text: string): Promise<Note>;
  /** Drops a note not yet sent back. */
  removeNote(itemId: string, noteId: string): Promise<void>;
  /** Puts a note the maker marked back on the newest version, open. */
  reopenNote(itemId: string, noteId: string): Promise<Note>;
  cancel(itemId: string): Promise<Item>;
  /** Hides a result (every version) from the studio's lists and screens. Refused while it is being made. */
  archive(itemId: string): Promise<Item>;
  /** Puts an archived result back. */
  unarchive(itemId: string): Promise<Item>;
  /** Deletes an archived result for good, files and all. Answers the ids of the versions removed. */
  deleteItem(itemId: string): Promise<string[]>;
  subscribe(onEvent: (event: { type: string } & Record<string, unknown>) => void, onOpen: () => void, onClose: () => void): () => void;
}

const enc = encodeURIComponent;

export function createDepartmentApi(info: BackendInfo): DepartmentApi {
  const call = <T>(method: string, path: string, body?: unknown) => api<T>(info, method, path, body);
  return {
    snapshot: () => call<DepartmentsSnapshot>("GET", "/departments/snapshot"),
    place: (kindId, plotId) => call<Department>("POST", "/departments", { kindId, plotId }),
    remove: async (deptId) => void (await call("DELETE", `/departments/${enc(deptId)}`)),
    setTeamsWithoutAsking: (deptId, on) => call<Department>("PUT", `/departments/${enc(deptId)}/settings`, { teamsWithoutAsking: on }),
    newJob: (deptId, brief, count, options) => call<Job>("POST", `/departments/${enc(deptId)}/jobs`, { brief, count, ...options }),
    finish: (jobId) => call<Job>("POST", `/jobs/${enc(jobId)}/finish`),
    answer: (jobId, allow) => call<Job>("POST", `/jobs/${enc(jobId)}/answer`, { allow }),
    approve: (itemId) => call<Item>("POST", `/items/${enc(itemId)}/approve`),
    comment: (itemId, text) => call<Item>("POST", `/items/${enc(itemId)}/comment`, { text }),
    redo: (itemId) => call<Item>("POST", `/items/${enc(itemId)}/redo`),
    retry: (itemId) => call<Item>("POST", `/items/${enc(itemId)}/retry`),
    async file(itemId, part = "main") {
      const query = part === "main" ? "" : `?part=${enc(part)}`;
      const res = await fetch(`${info.url}/items/${enc(itemId)}/file${query}`, { headers: { Authorization: `Bearer ${info.token}` } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return URL.createObjectURL(await res.blob());
    },
    async report(itemId) {
      const res = await fetch(`${info.url}/items/${enc(itemId)}/file?part=report`, { headers: { Authorization: `Bearer ${info.token}` } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as RenderReport;
    },
    async signed(itemId) {
      const { url } = await call<{ url: string }>("POST", `/items/${enc(itemId)}/signed`, { part: "main" });
      return new URL(url, info.url).toString();
    },
    addNote: (itemId, note) => call<Note>("POST", `/items/${enc(itemId)}/notes`, note),
    changeNote: (itemId, noteId, text) => call<Note>("PATCH", `/items/${enc(itemId)}/notes/${enc(noteId)}`, { text }),
    removeNote: async (itemId, noteId) => void (await call("DELETE", `/items/${enc(itemId)}/notes/${enc(noteId)}`)),
    reopenNote: (itemId, noteId) => call<Note>("POST", `/items/${enc(itemId)}/notes/${enc(noteId)}/reopen`),
    cancel: (itemId) => call<Item>("POST", `/items/${enc(itemId)}/cancel`),
    archive: (itemId) => call<Item>("POST", `/items/${enc(itemId)}/archive`),
    unarchive: (itemId) => call<Item>("POST", `/items/${enc(itemId)}/unarchive`),
    deleteItem: async (itemId) => (await call<{ removed: string[] }>("DELETE", `/items/${enc(itemId)}`)).removed,
    subscribe(onEvent, onOpen, onClose) {
      const socket = openSocket(info, { onEvent: (e) => onEvent(e as { type: string } & Record<string, unknown>), onOpen, onClose });
      return () => socket.close();
    },
  };
}
