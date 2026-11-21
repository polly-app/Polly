// Notes pinned to a moment and a spot. Pure: the editors and their tests share these.

import type { Marks, Note, NoteEdit, RenderReport } from "../types";
import { clock } from "../work";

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
  // A hand edit or a stretch has no spot on the picture; they show on the timeline.
  return notes.filter((n) => !n.edit && n.to == null && (n.at === null || Math.abs(n.at - time) <= near));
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

/** A note's state in words: an open note already sent back is waiting on the maker. */
export function noteStateWord(note: Note): string {
  return note.state === "open" && note.versionId ? "Sent" : NOTE_STATE_WORD[note.state];
}

/** Whether the user can still change or remove the note (open and not yet sent back). */
export const isDraft = (note: Note): boolean => note.state === "open" && !note.versionId;

// --- Elements on the picture ------------------------------------------------------------------

export type Frame = [number, number, number, number];
export type Shown = { id: string; label: string; box: Frame };

/** The elements on the picture at a moment, smallest first, each with its box as 0..1 of the
 * frame: the report's sample nearest that moment (or its one box). */
export function elementsAt(report: RenderReport | null, time: number): Shown[] {
  if (!report) return [];
  const w = report.width || 1;
  const h = report.height || 1;
  const out = new Map<string, Shown & { area: number }>();
  for (const scene of report.scenes) {
    for (const el of scene.elements) {
      const from = el.from ?? scene.from;
      const to = el.to ?? scene.to;
      if (time < from - 1e-3 || time > to + 1e-3 || out.has(el.id)) continue;
      let box: Frame | null = el.box;
      if (el.boxes?.length) {
        const near = el.boxes.reduce((a, b) => (Math.abs(b.at - time) < Math.abs(a.at - time) ? b : a));
        const [x, y, bw, bh] = near.box;
        box = [x / w, y / h, bw / w, bh / h];
      }
      if (!box || box[2] <= 0 || box[3] <= 0) continue;
      out.set(el.id, { id: el.id, label: el.label || el.id, box, area: box[2] * box[3] });
    }
  }
  return [...out.values()].sort((a, b) => a.area - b.area).map(({ area: _a, ...e }) => e);
}

/** The elements under a spot (0..1) at a moment, smallest first. */
export function elementsUnder(report: RenderReport | null, time: number, spot: { x: number; y: number }): Shown[] {
  return elementsAt(report, time).filter(({ box: [x, y, w, h] }) => spot.x >= x && spot.x <= x + w && spot.y >= y && spot.y <= y + h);
}

/** The box around a drawing, [x, y, w, h] as 0..1, or null. */
export function marksBox(marks: Marks | undefined): Frame | null {
  const points = (marks ?? []).flat();
  if (!points.length) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}

/** Fewer points for a stroke: drops points closer than `gap` (0..1 of the frame) to the last kept,
 * always keeping the first and the last. */
export function thin(points: readonly [number, number][], gap = 0.004): [number, number][] {
  const r = (v: number) => Math.round(v * 10000) / 10000;
  const out: [number, number][] = [];
  points.forEach((p, i) => {
    const last = out.at(-1);
    if (!last || i === points.length - 1 || Math.hypot(p[0] - last[0], p[1] - last[1]) >= gap) out.push([r(p[0]), r(p[1])]);
  });
  return out;
}

// --- The timeline's element tracks ------------------------------------------------------------

export type Clip = { id: string; label: string; from: number; to: number; tag: string };
export type Track = { track: number; clips: Clip[] };

/** The composition's elements as timeline tracks (by `data-track-index`), scenes left out (they
 * have their own lane). Older reports without `elements` are read from their scenes. */
export function tracksOf(report: RenderReport | null): Track[] {
  if (!report) return [];
  const sceneIds = new Set(report.scenes.map((s) => s.id).filter(Boolean));
  const rows: (Clip & { track: number | null })[] = [];
  if (report.elements?.length) {
    for (const e of report.elements) if (!e.scene && !sceneIds.has(e.id)) rows.push({ id: e.id, label: e.label || e.id, from: e.from, to: e.to, tag: e.tag ?? "", track: e.track ?? null });
  } else {
    const seen = new Set<string>();
    report.scenes.forEach((scene) =>
      scene.elements.forEach((e, i) => {
        if (seen.has(e.id)) return;
        seen.add(e.id);
        rows.push({ id: e.id, label: e.label || e.id, from: e.from ?? scene.from, to: e.to ?? scene.to, tag: e.tag ?? "", track: e.track ?? i + 1 });
      }),
    );
  }
  const tracks = new Map<number, Clip[]>();
  for (const { track, ...clip } of rows) {
    // Without a track index, the first track where it does not overlap anything.
    let t = track;
    if (t === null) {
      t = 1;
      while ((tracks.get(t) ?? []).some((c) => c.from < clip.to && c.to > clip.from)) t++;
    }
    tracks.set(t, [...(tracks.get(t) ?? []), clip]);
  }
  return [...tracks.entries()].sort((a, b) => a[0] - b[0]).map(([track, clips]) => ({ track, clips: clips.sort((a, b) => a.from - b.from) }));
}

/** The nearest target within `tolerance` seconds, else the time on a 0.1 s grid. */
export function snapTime(t: number, targets: readonly number[], tolerance: number): number {
  let best: number | null = null;
  for (const x of targets) if (Math.abs(x - t) <= tolerance && (best === null || Math.abs(x - t) < Math.abs(best - t))) best = x;
  return best ?? Math.round(t * 10) / 10;
}

const sec = (t: number | null | undefined) => clock(t ?? 0, true);

/** A hand edit in words, for the notes list: "Move Title to 0:02.0 – 0:06.0". */
export function editLabel(edit: NoteEdit, at: number | null, label = edit.element): string {
  switch (edit.op) {
    case "split":
      return `Split ${label} at ${sec(at)}`;
    case "delete":
      return `Delete ${label}`;
    case "move":
      return `Move ${label} to ${sec(edit.start)} – ${sec(edit.end)}`;
    case "trim":
      return `Trim ${label} to ${sec(edit.start)} – ${sec(edit.end)}`;
    case "speed":
      return `Play ${label} at ${edit.value}× speed`;
    case "volume":
      return `${label} volume to ${Math.round((edit.value ?? 0) * 100)}%`;
  }
}

/** Where a clip sits once the open edits on it are applied (for drawing them on the timeline). */
export function editedClip(clip: Clip, edits: readonly Note[]): { from: number; to: number; deleted: boolean; cuts: number[]; badge: string } {
  let { from, to } = clip;
  let deleted = false;
  const cuts: number[] = [];
  let badge = "";
  for (const n of edits) {
    const e = n.edit;
    if (!e || e.element !== clip.id) continue;
    if ((e.op === "move" || e.op === "trim") && e.start != null && e.end != null) [from, to] = [e.start, e.end];
    else if (e.op === "delete") deleted = true;
    else if (e.op === "split" && n.at !== null) cuts.push(n.at);
    else if (e.op === "speed") badge = `${e.value}×`;
    else if (e.op === "volume") badge = `${Math.round((e.value ?? 0) * 100)}%`;
  }
  return { from, to, deleted, cuts, badge };
}

/** "3 notes, 1 open". */
export function notesLine(notes: readonly Note[]): string {
  if (!notes.length) return "No notes yet";
  const open = notes.filter((n) => n.state === "open").length;
  const total = `${notes.length} ${notes.length === 1 ? "note" : "notes"}`;
  return open ? `${total}, ${open} open` : total;
}
