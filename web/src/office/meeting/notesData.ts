// The notes read for display (spec meeting-notes). Guests get the notes as Markdown in one fixed
// shape (Summary, Decisions, Action items as `- [ ] Owner: what (due)`); this reads them back the
// way the host's backend does (`meetings/notes.py`), and builds the file people download. Pure.

export type NoteAction = { n: number; owner: string; text: string; due: string; done: boolean };
export type NoteSections = { summary: string[]; decisions: string[]; actions: NoteAction[]; other: { title: string; lines: string[] }[] };

const HEAD = /^#{1,3}\s+(.+?)\s*#*\s*$/;
const ITEM = /^\s*[-*+]\s+(?:\[( |x|X)\]\s+)?(.+?)\s*$/;
const OWNER = /^(?:\*\*)?([^:*]{1,40}?)(?:\*\*)?\s*:\s+(.+)$/;
const DUE = /\s*\((?:due\s*:?\s*)?([^()]{1,40})\)\s*$/i;
const NONE = new Set(["none", "none.", "nothing", "n/a", "-", "no decisions", "no action items"]);

export function noteSections(markdown: string): NoteSections {
  const out: NoteSections = { summary: [], decisions: [], actions: [], other: [] };
  let current: "summary" | "decisions" | "actions" | "other" | "" = "";
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.summary.push(para.join(" "));
    para = [];
  };
  for (const raw of markdown.split("\n")) {
    const line = raw.trimEnd();
    const head = HEAD.exec(line);
    if (head) {
      if (current === "summary") flush();
      const name = head[1].toLowerCase();
      current = name.includes("summary") ? "summary" : name.includes("decision") ? "decisions" : name.includes("action") ? "actions" : "other";
      if (current === "other") out.other.push({ title: head[1], lines: [] });
      continue;
    }
    if (!line.trim()) {
      if (current === "summary") flush();
      continue;
    }
    const item = ITEM.exec(line);
    if (current === "summary") para.push(item ? item[2] : line.trim());
    else if (current === "decisions" && item && !NONE.has(item[2].trim().toLowerCase())) out.decisions.push(item[2].trim());
    else if (current === "actions" && item && !NONE.has(item[2].trim().toLowerCase())) {
      let body = item[2].trim();
      let due = "";
      const d = DUE.exec(body);
      if (d) {
        due = d[1].trim();
        body = body.slice(0, d.index).trim();
      }
      let owner = "";
      const o = OWNER.exec(body);
      if (o) {
        owner = o[1].trim();
        body = o[2].trim();
      }
      out.actions.push({ n: out.actions.length + 1, owner, text: body, due, done: item[1] === "x" || item[1] === "X" });
    } else if (current === "other" && out.other.length) out.other[out.other.length - 1].lines.push(item ? item[2] : line.trim());
  }
  if (current === "summary") flush();
  return out;
}

/** Inline Markdown the notes may use, split for drawing: plain, **bold** and `code` runs. */
export function inlineRuns(text: string): { kind: "text" | "bold" | "code"; text: string }[] {
  const out: { kind: "text" | "bold" | "code"; text: string }[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > at) out.push({ kind: "text", text: text.slice(at, m.index) });
    out.push(m[1] !== undefined ? { kind: "bold", text: m[1] } : { kind: "code", text: m[2] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ kind: "text", text: text.slice(at) });
  return out;
}

/** The downloaded file: a title and the meeting's line, then the notes as they came. */
export function notesFile(title: string, markdown: string, meta: { at: number; by: string; people?: string[] }): string {
  const when = new Date(meta.at).toLocaleString([], { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const lines = [`# Meeting notes: ${title}`, "", `${when}${meta.by ? ` · Written by ${meta.by}` : ""}`];
  if (meta.people?.length) lines.push(`Who came: ${meta.people.join(", ")}`);
  return [...lines, "", markdown.trim(), ""].join("\n");
}

/** A file name for the download: "Meeting notes - Q4 launch review - 2026-11-24.md". */
export function notesFileName(title: string, at: number): string {
  const d = new Date(at);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Meeting";
  return `Meeting notes - ${safe} - ${day}.md`;
}

/** Saves the notes as a Markdown file (a blob link; works in the browser and the Mac app's web view). */
export function downloadNotes(title: string, markdown: string, meta: { at: number; by: string; people?: string[] }): void {
  const blob = new Blob([notesFile(title, markdown, meta)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = notesFileName(title, meta.at);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The size a screen's still is drawn at: the frame's, no wider than `max` (stillShot.ts). */
export function stillSize(w: number, h: number, max: number): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: 0, h: 0 };
  const k = Math.min(1, max / w);
  return { w: Math.round(w * k), h: Math.round(h * k) };
}
