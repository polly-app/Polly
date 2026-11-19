// Notes pinned to a moment and a spot. Pure: the editors and their tests share these.

import type { Note, RenderReport } from "../types";

export type Box = { left: number; top: number; width: number; height: number };

/**
 * Where the media sits inside its box when it is fitted whole (letterboxed): a 16:9 video in a
 * square box has bars above and below. Sizes in pixels.
 */
export function fitted(box: { width: number; height: number }, media: { width: number; height: number }): Box {
  if (box.width <= 0 || box.height <= 0 || media.width <= 0 || media.height <= 0) return { left: 0, top: 0, width: box.width, height: box.height };
  const scale = Math.min(box.width / media.width, box.height / media.height);
  const width = media.width * scale;
  const height = media.height * scale;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}

/**
 * The spot (0..1 of the picture) for a click at (x, y) in the box, or null when the click fell on
 * the bars around the picture.
 */
export function spotAt(click: { x: number; y: number }, box: { width: number; height: number }, media: { width: number; height: number }): { x: number; y: number } | null {
  const f = fitted(box, media);
  const x = (click.x - f.left) / f.width;
  const y = (click.y - f.top) / f.height;
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
  return { x: round(x), y: round(y) };
}

const round = (v: number) => Math.round(v * 10000) / 10000;

/** A note's spot back in the box, in pixels (for drawing its pin). */
export function pinAt(note: Pick<Note, "x" | "y">, box: { width: number; height: number }, media: { width: number; height: number }): { x: number; y: number } {
  const f = fitted(box, media);
  return { x: f.left + note.x * f.width, y: f.top + note.y * f.height };
}

/** Notes in the order they are read: by moment (a poster's notes have none), then by when written. */
export function orderNotes(notes: readonly Note[]): Note[] {
  return [...notes].sort((a, b) => (a.at ?? -1) - (b.at ?? -1) || a.createdAt - b.createdAt);
}

/** Notes shown on the picture right now: a poster's always; a timed one's within `near` seconds. */
export function notesNow(notes: readonly Note[], time: number, near = 0.75): Note[] {
  return notes.filter((n) => n.at === null || Math.abs(n.at - time) <= near);
}

/** Marker positions along a timeline (0..1), one per note with a moment. */
export function markers(notes: readonly Note[], duration: number): { note: Note; left: number }[] {
  if (!(duration > 0)) return [];
  return orderNotes(notes)
    .filter((n) => n.at !== null)
    .map((note) => ({ note, left: Math.min(1, Math.max(0, (note.at as number) / duration)) }));
}

/** The render report's scene at a moment, or null. */
export function sceneAt(report: RenderReport | null, time: number): RenderReport["scenes"][number] | null {
  if (!report) return null;
  return report.scenes.find((s) => time >= s.from && time < s.to) ?? report.scenes.at(-1) ?? null;
}

/** The smallest element of the report under a spot at a moment (what the note points at), or null. */
export function elementAt(report: RenderReport | null, time: number, spot: { x: number; y: number }): { id: string; label: string } | null {
  const scene = sceneAt(report, time);
  if (!scene) return null;
  let best: { id: string; label: string; area: number } | null = null;
  for (const el of scene.elements) {
    if (!el.box) continue;
    const [x, y, w, h] = el.box;
    if (spot.x < x || spot.x > x + w || spot.y < y || spot.y > y + h) continue;
    const area = w * h;
    if (!best || area < best.area) best = { id: el.id, label: el.label, area };
  }
  return best ? { id: best.id, label: best.label } : null;
}

export const NOTE_STATE_WORD: Record<Note["state"], string> = {
  open: "Open",
  dealt: "Dealt with",
  not_dealt: "Not dealt with",
};

/** "3 notes, 1 open". */
export function notesLine(notes: readonly Note[]): string {
  if (!notes.length) return "No notes yet";
  const open = notes.filter((n) => n.state === "open").length;
  const total = `${notes.length} ${notes.length === 1 ? "note" : "notes"}`;
  return open ? `${total}, ${open} open` : total;
}
