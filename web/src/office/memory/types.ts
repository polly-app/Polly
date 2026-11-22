// Memory on the wire (the backend's `memory/models.py`). A scope is an agent id, or "office" for
// the memory every agent shares.

export type Source = "user" | "agent" | "content";
export type Entry = { id: string; section: string; text: string; source: Source; pinned: boolean; by: string; createdAt: number };
export type Section = { key: string; title: string; hint: string; entries: Entry[] };
export type JournalDay = { day: string; lines: string[] };
export type Memory = { scope: string; path: string; sections: Section[]; journal: JournalDay[] };

export const OFFICE = "office";
