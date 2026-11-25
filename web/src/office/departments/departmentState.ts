// The kit's data on the page, and how a `/ws` event changes it. Pure.

import type { Department, DepartmentKind, DepartmentsSnapshot, EngineStatus, ImagesStatus, Item, Job, Note, RenderProgress } from "./types";

export type DepartmentsData = {
  kinds: DepartmentKind[];
  departments: Record<string, Department>;
  jobs: Record<string, Job>;
  items: Record<string, Item>;
  images: ImagesStatus;
  motion: boolean;
  engine: EngineStatus;
  notes: Record<string, Note>;
  /** Renders in flight, by item id. */
  progress: Record<string, RenderProgress>;
};

const NO_ENGINE: EngineStatus = { ready: false, message: "" };

export const EMPTY_DEPARTMENTS: DepartmentsData = {
  kinds: [],
  departments: {},
  jobs: {},
  items: {},
  images: { ready: false, provider: "", model: "", message: "" },
  motion: false,
  engine: NO_ENGINE,
  notes: {},
  progress: {},
};

const byId = <T extends { id: string }>(list: readonly T[]): Record<string, T> => Object.fromEntries(list.map((x) => [x.id, x]));

export function fromSnapshot(s: DepartmentsSnapshot): DepartmentsData {
  const progress = Object.fromEntries((s.progress ?? []).map((p) => [p.itemId, p]));
  return {
    kinds: s.kinds,
    departments: byId(s.departments),
    jobs: byId(s.jobs),
    items: byId(s.items),
    images: s.images,
    motion: s.motion,
    engine: s.engine ?? NO_ENGINE,
    notes: byId(s.notes ?? []),
    progress,
  };
}

export type DepartmentEvent =
  | { type: "department.state"; department: Department }
  | { type: "department.removed"; id: string }
  | { type: "job.state"; job: Job }
  | { type: "item.state"; item: Item }
  | { type: "item.removed"; itemId: string }
  | { type: "note.added" | "note.updated"; note: Note }
  | { type: "note.removed"; noteId: string; itemId: string }
  | { type: "render.progress"; progress: RenderProgress }
  | { type: "render.done"; itemId: string };

const TYPES = new Set(["department.state", "department.removed", "job.state", "item.state", "item.removed", "note.added", "note.updated", "note.removed", "render.progress", "render.done"]);

/** The event, when it is one of the kit's and well formed; else null. */
export function readDepartmentEvent(raw: { type: string } & Record<string, unknown>): DepartmentEvent | null {
  if (!TYPES.has(raw.type)) return null;
  const has = (key: string) => typeof raw[key] === "object" && raw[key] !== null && typeof (raw[key] as { id?: unknown }).id === "string";
  if (raw.type === "department.removed") return typeof raw.id === "string" ? (raw as unknown as DepartmentEvent) : null;
  if (raw.type === "department.state") return has("department") ? (raw as unknown as DepartmentEvent) : null;
  if (raw.type === "job.state") return has("job") ? (raw as unknown as DepartmentEvent) : null;
  if (raw.type === "note.added" || raw.type === "note.updated") return has("note") ? (raw as unknown as DepartmentEvent) : null;
  if (raw.type === "note.removed") return typeof raw.noteId === "string" ? (raw as unknown as DepartmentEvent) : null;
  if (raw.type === "item.removed") return typeof raw.itemId === "string" ? (raw as unknown as DepartmentEvent) : null;
  if (raw.type === "render.done") return typeof raw.itemId === "string" ? (raw as unknown as DepartmentEvent) : null;
  if (raw.type === "render.progress") {
    const p = raw.progress as { itemId?: unknown; done?: unknown } | null;
    return p && typeof p === "object" && typeof p.itemId === "string" && typeof p.done === "number" ? (raw as unknown as DepartmentEvent) : null;
  }
  return has("item") ? (raw as unknown as DepartmentEvent) : null;
}

export function reduce(data: DepartmentsData, e: DepartmentEvent): DepartmentsData {
  switch (e.type) {
    case "department.state":
      return { ...data, departments: { ...data.departments, [e.department.id]: e.department } };
    case "department.removed": {
      const { [e.id]: _gone, ...departments } = data.departments;
      const jobs = Object.fromEntries(Object.entries(data.jobs).filter(([, j]) => j.departmentId !== e.id));
      const items = Object.fromEntries(Object.entries(data.items).filter(([, i]) => i.departmentId !== e.id));
      const notes = Object.fromEntries(Object.entries(data.notes).filter(([, n]) => n.itemId in items));
      return { ...data, departments, jobs, items, notes };
    }
    case "job.state":
      return { ...data, jobs: { ...data.jobs, [e.job.id]: e.job } };
    case "item.state": {
      const items = { ...data.items, [e.item.id]: e.item };
      // A render that is no longer being made has no progress left to show.
      if (e.item.state !== "making" && e.item.id in data.progress) {
        const { [e.item.id]: _done, ...progress } = data.progress;
        return { ...data, items, progress };
      }
      return { ...data, items };
    }
    case "item.removed": {
      // Deleted for good: the item, its notes and any progress go.
      if (!(e.itemId in data.items)) return data;
      const { [e.itemId]: _gone, ...items } = data.items;
      const notes = Object.fromEntries(Object.entries(data.notes).filter(([, n]) => n.itemId !== e.itemId));
      const { [e.itemId]: _left, ...progress } = data.progress;
      return { ...data, items, notes, progress };
    }
    case "note.added":
    case "note.updated":
      return { ...data, notes: { ...data.notes, [e.note.id]: e.note } };
    case "note.removed": {
      if (!(e.noteId in data.notes)) return data;
      const { [e.noteId]: _gone, ...notes } = data.notes;
      return { ...data, notes };
    }
    case "render.progress":
      return { ...data, progress: { ...data.progress, [e.progress.itemId]: e.progress } };
    case "render.done": {
      const { [e.itemId]: _done, ...progress } = data.progress;
      return { ...data, progress };
    }
  }
}

/** A department's jobs and items, as lists: all of them, or with `teamId` only that team's (its floor's canvas). */
export function departmentParts(data: DepartmentsData, deptId: string, teamId: string | null = null): { jobs: Job[]; items: Item[] } {
  const jobs = Object.values(data.jobs).filter((j) => j.departmentId === deptId && (!teamId || (j.from.kind === "team" && j.from.id === teamId)));
  const ids = new Set(jobs.map((j) => j.id));
  return { jobs, items: Object.values(data.items).filter((i) => i.departmentId === deptId && ids.has(i.jobId)) };
}

/** How many results wait for the user in a department (archived ones never do). */
export function waitingCount(data: DepartmentsData, deptId: string): number {
  const newest = new Map<string, Item>();
  for (const item of Object.values(data.items)) {
    if (item.departmentId !== deptId) continue;
    const key = item.group || item.id;
    const seen = newest.get(key);
    if (!seen || item.version > seen.version) newest.set(key, item);
  }
  const open = new Set(Object.values(data.jobs).filter((j) => j.departmentId === deptId && j.status !== "done" && j.status !== "cancelled").map((j) => j.id));
  return [...newest.values()].filter((i) => i.state === "review" && !i.archivedAt && open.has(i.jobId)).length;
}

export const kindOf = (data: DepartmentsData, dept: Department): DepartmentKind | undefined => data.kinds.find((k) => k.id === dept.kindId);

/** An item's notes, oldest first. */
export const notesOf = (data: DepartmentsData, itemId: string): Note[] =>
  Object.values(data.notes)
    .filter((n) => n.itemId === itemId)
    .sort((a, b) => a.createdAt - b.createdAt);
