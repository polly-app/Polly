// What the page knows about departments: the kinds, the buildings, their jobs and items. Module
// state with listeners, like the other office stores.
//
// The world draws buildings from this, so it starts once with the office and follows `/ws`. In a
// plain browser with no backend it runs the built-in demo (`demo.ts`); inside the app it never
// shows demo data: with no backend it says it is offline and keeps trying.

import { useSyncExternalStore } from "react";
import { isNative } from "../../shared/bridge";
import { BackendError, type BackendInfo, discoverBackend } from "../agents/backend";
import { createDemoApi } from "./demo";
import { createDepartmentApi, type DepartmentApi, type FilePart, type JobOptions, type NewNote } from "./departmentApi";
import { type DepartmentsData, EMPTY_DEPARTMENTS, fromSnapshot, readDepartmentEvent, reduce } from "./departmentState";
import type { Item, Note, RenderReport } from "./types";
import { registerDevArea } from "../dev/areas";

export type DepartmentsState = {
  data: DepartmentsData;
  /** `connecting` until the first answer; `demo` is the built-in sample; `offline`: no backend. */
  status: "connecting" | "ready" | "demo" | "offline" | "error";
  error: string;
  /** What is being changed right now (an item id, a job id, "place", a department id). */
  busy: Record<string, true>;
  /** The last thing that went wrong, in plain words. */
  notice: string;
};

let state: DepartmentsState = { data: EMPTY_DEPARTMENTS, status: "connecting", error: "", busy: {}, notice: "" };
const listeners = new Set<() => void>();
function set(patch: Partial<DepartmentsState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

let api: DepartmentApi | null = null;
let stopEvents: (() => void) | null = null;
let started = false;
let retryTimer: ReturnType<typeof setInterval> | null = null;
let backendInfo: BackendInfo | null = null;

const sentence = (error: unknown, fallback: string): string => (error instanceof Error && error.message && !/^HTTP \d+$/.test(error.message) ? error.message : fallback);

async function load(from: DepartmentApi, mode: "ready" | "demo"): Promise<boolean> {
  try {
    const snap = await from.snapshot();
    if (api !== from) return false;
    set({ data: fromSnapshot(snap), status: mode, error: "" });
    return true;
  } catch (error) {
    if (api !== from) return false;
    if (error instanceof BackendError) set({ status: "error", error: error.message || "The backend could not read the buildings." });
    return false;
  }
}

function listen(from: DepartmentApi, mode: "ready" | "demo") {
  stopEvents?.();
  stopEvents = from.subscribe(
    (raw) => {
      const event = readDepartmentEvent(raw);
      if (event && api === from) set({ data: reduce(state.data, event) });
    },
    () => void load(from, mode),
    () => undefined,
  );
}

function useDemo() {
  if (api && state.status === "demo") return;
  api = createDemoApi();
  listen(api, "demo");
}

async function tryBackend(info: BackendInfo): Promise<boolean> {
  const next = createDepartmentApi(info);
  const previous = api;
  api = next;
  const ok = await load(next, "ready");
  if (ok) {
    listen(next, "ready");
    return true;
  }
  if (api === next && state.status !== "error") {
    // Nothing answered.
    api = previous;
    if (!api) {
      if (isNative()) set({ status: "offline" });
      else useDemo();
    }
  }
  return false;
}

function keepTrying() {
  if (retryTimer) return;
  retryTimer = setInterval(async () => {
    if (state.status === "ready" || !backendInfo) return;
    if (await tryBackend(backendInfo)) {
      clearInterval(retryTimer!);
      retryTimer = null;
    }
  }, 5000);
}

// --- Pictures ---------------------------------------------------------------------------------

const MAX_FILES = 80;
const files = new Map<string, Promise<string>>();

/** An item's file (or a part of it) as a URL the page can show. Cached by item, file and part. */
export function fileUrl(item: Pick<Item, "id" | "file">, part: FilePart = "main"): Promise<string> | null {
  if (!api || !item.file) return null;
  const key = `${item.id}:${item.file}:${part}`;
  let url = files.get(key);
  if (!url) {
    url = api.file(item.id, part);
    url.catch(() => files.delete(key));
    files.set(key, url);
    while (files.size > MAX_FILES) {
      const [oldest, value] = files.entries().next().value as [string, Promise<string>];
      files.delete(oldest);
      void value.then((u) => u.startsWith("blob:") && URL.revokeObjectURL(u), () => {});
    }
  }
  return url;
}

const reports = new Map<string, Promise<RenderReport | null>>();

/** An item's render report (cached by item and file), or null when it has none. */
export function reportOf(item: Pick<Item, "id" | "file" | "report">): Promise<RenderReport | null> {
  if (!api || !item.file || !item.report) return Promise.resolve(null);
  const key = `${item.id}:${item.file}`;
  let report = reports.get(key);
  if (!report) {
    report = api.report(item.id).catch(() => null);
    reports.set(key, report);
  }
  return report;
}

/** A short-lived address a sandboxed frame can load (never carries the token). */
export function signedUrl(itemId: string): Promise<string> | null {
  return api ? api.signed(itemId) : null;
}

// --- Changes ----------------------------------------------------------------------------------

async function change<T>(key: string, fallback: string, run: (api: DepartmentApi) => Promise<T>): Promise<T | null> {
  if (!api) {
    set({ notice: "Polly's backend is not running, so this could not be done." });
    return null;
  }
  set({ busy: { ...state.busy, [key]: true }, notice: "" });
  try {
    return await run(api);
  } catch (error) {
    set({ notice: sentence(error, fallback) });
    return null;
  } finally {
    const { [key]: _done, ...busy } = state.busy;
    set({ busy });
  }
}

/** Puts a record the backend answered with into the data at once (the event follows). */
const put = {
  item: (item: Item | null) => item && set({ data: reduce(state.data, { type: "item.state", item }) }),
};

/** Marks every version of `item`'s result archived (`at`, seconds) or not (null) at once; the events follow. */
function markGroup(item: Item, at: number | null) {
  const group = item.group || item.id;
  let data = state.data;
  for (const i of Object.values(data.items)) {
    if ((i.group || i.id) !== group || i.jobId !== item.jobId) continue;
    const archivedAt = at === null ? null : (i.archivedAt ?? item.archivedAt ?? at);
    data = reduce(data, { type: "item.state", item: { ...i, archivedAt } });
  }
  set({ data });
}

export const departmentStore = {
  get: (): DepartmentsState => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Connects once. The office calls this when it mounts. */
  start() {
    if (started) return;
    started = true;
    const search = typeof location === "undefined" ? "" : location.search;
    if (new URLSearchParams(search).get("backend") === "fake") {
      useDemo();
      return;
    }
    let heard = false;
    discoverBackend((info) => {
      heard = true;
      backendInfo = info;
      void tryBackend(info).then((ok) => !ok && keepTrying());
    });
    // No address at all (a plain browser): the demo, or "offline" inside the app.
    setTimeout(() => {
      if (heard || api) return;
      if (isNative()) set({ status: "offline" });
      else useDemo();
    }, 2500);
  },
  retry: () => backendInfo && void tryBackend(backendInfo),
  /** The backend the store talks to, once it answers (null in the demo and while offline). */
  backend: (): BackendInfo | null => (state.status === "ready" ? backendInfo : null),
  clearNotice: () => set({ notice: "" }),
  /** Shows a short line to the user (the studio views' notice). */
  say: (notice: string) => set({ notice }),
  demo: () => state.status === "demo",

  place: (kindId: string, plotId: string) => change("place", "The building could not be placed. Try again.", (a) => a.place(kindId, plotId)),
  remove: (deptId: string) => change(deptId, "The building could not be removed. Try again.", (a) => a.remove(deptId).then(() => true)),
  setTeamsWithoutAsking: (deptId: string, on: boolean) => change(`${deptId}:settings`, "That could not be saved.", (a) => a.setTeamsWithoutAsking(deptId, on)),
  newJob: (deptId: string, brief: string, count: number, options?: JobOptions) =>
    change("job", "The job could not be started. Try again.", (a) => a.newJob(deptId, brief, count, options)),
  finish: (jobId: string) => change(jobId, "That could not be done.", (a) => a.finish(jobId)),
  answer: (jobId: string, allow: boolean) => change(jobId, "That could not be done.", (a) => a.answer(jobId, allow)),
  approve: async (itemId: string) => put.item(await change(itemId, "That could not be approved.", (a) => a.approve(itemId))),
  comment: async (itemId: string, text: string) => !!(await change(itemId, "The comment could not be sent.", (a) => a.comment(itemId, text))),
  redo: async (itemId: string) => !!(await change(itemId, "That could not be sent back.", (a) => a.redo(itemId))),
  addNote: async (itemId: string, note: NewNote): Promise<Note | null> => {
    const made = await change(`${itemId}:note`, "The note could not be sent.", (a) => a.addNote(itemId, note));
    if (made) set({ data: reduce(state.data, { type: "note.added", note: made }) });
    return made;
  },
  changeNote: async (itemId: string, noteId: string, text: string): Promise<boolean> => {
    const made = await change(`${noteId}:note`, "The note could not be changed.", (a) => a.changeNote(itemId, noteId, text));
    if (made) set({ data: reduce(state.data, { type: "note.updated", note: made }) });
    return !!made;
  },
  removeNote: async (itemId: string, noteId: string): Promise<boolean> => {
    const done = await change(`${noteId}:note`, "The note could not be removed.", (a) => a.removeNote(itemId, noteId).then(() => true));
    if (done) set({ data: reduce(state.data, { type: "note.removed", noteId, itemId }) });
    return !!done;
  },
  reopenNote: async (itemId: string, noteId: string): Promise<Note | null> => {
    const made = await change(`${noteId}:note`, "The note could not be reopened.", (a) => a.reopenNote(itemId, noteId));
    if (made) set({ data: reduce(state.data, { type: "note.added", note: made }) });
    return made;
  },
  /** Archives the result `itemId` belongs to (every version). */
  archive: async (itemId: string): Promise<boolean> => {
    const done = await change(itemId, "That could not be archived.", (a) => a.archive(itemId));
    if (done) markGroup(done, Date.now() / 1000);
    return !!done;
  },
  /** Puts an archived result back. */
  unarchive: async (itemId: string): Promise<boolean> => {
    const done = await change(itemId, "That could not be restored.", (a) => a.unarchive(itemId));
    if (done) markGroup(done, null);
    return !!done;
  },
  /** Deletes an archived result for good. */
  deleteItem: async (itemId: string): Promise<boolean> => {
    const removed = await change(itemId, "That could not be deleted.", (a) => a.deleteItem(itemId));
    if (removed) set({ data: removed.reduce((d, id) => reduce(d, { type: "item.removed", itemId: id }), state.data) });
    return !!removed;
  },
  cancel: async (itemId: string) => put.item(await change(itemId, "The render could not be stopped.", (a) => a.cancel(itemId))),
  retryItem: async (itemId: string) => put.item(await change(itemId, "That could not be tried again.", (a) => a.retry(itemId))),
};

export const useDepartments = (): DepartmentsState => useSyncExternalStore(departmentStore.subscribe, departmentStore.get);

// The dev hook's `departments` area (spec dev-mcp).
registerDevArea("departments", () => {
  const { data, status, notice, busy } = state;
  return {
    status,
    notice,
    busy: Object.keys(busy),
    departments: Object.values(data.departments).map((d) => ({ id: d.id, kind: d.kindId, name: d.name, plotId: d.plotId, status: d.status, residents: d.residentIds.length })),
    jobs: Object.values(data.jobs).map((j) => ({ id: j.id, departmentId: j.departmentId, status: j.status })),
    items: Object.keys(data.items).length,
    rendering: Object.keys(data.progress),
  };
});
