// Pins over a picture, and the notes beside it.
//
// `NotesLayer` lies over the media's box. With the Comment tool (and in the Poster and Game
// editors) a click on the picture (not on the bars around it) picks a spot for a new note. The
// Video editor adds two tools: Select outlines the element under the cursor (from the render
// report; click again on the same spot for the element around it) and pins the note to it; Draw
// takes strokes over the picture, several strokes making one drawing. The notes of this moment
// show as numbered pins, a drawn note with its strokes.
//
// `NotesPanel` lists every note of the version on screen in reading order, each jumping to its
// moment. Notes not yet sent back can be changed or removed; notes the maker marked can be
// reopened on the newest version. It holds the box where a new note is written.

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Marks, Note, NoteEdit } from "../types";
import { clock } from "../work";
import { Icon } from "./icons";
import { editLabel, fitted, isDraft, marksBox, noteStateWord, orderNotes, pinAt, type Shown, spotAt, thin } from "./notes";

export type Spot = { x: number; y: number };
/** A note being written: its moment (and the end of its stretch), spot, the element under it or
 * picked, a drawing, a hand edit, and a picture of the frame (a game's, or one with the drawing). */
export type Pending = {
  at: number | null;
  to?: number | null;
  x: number;
  y: number;
  element: { id: string; label: string } | null;
  marks?: Marks;
  edit?: NoteEdit | null;
  still?: string;
};
export type Tool = "select" | "draw" | "comment";

/** The size of an element, kept current. */
export function useBoxSize<T extends HTMLElement>(): [React.RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

const path = (stroke: [number, number][]) => (stroke.length ? `M${stroke.map(([x, y]) => `${x} ${y}`).join("L")}` : "");

export function NotesLayer(props: {
  media: { width: number; height: number };
  /** Every note of the version, for numbering. */
  all: readonly Note[];
  /** The notes to pin right now. */
  shown: readonly Note[];
  pending: Pending | null;
  /** False while the picture cannot take a note (being made, or an old version). */
  enabled: boolean;
  onPick(spot: Spot, element?: Shown | null): void;
  onPickNote(note: Note): void;
  /** The tool in hand (the Video editor); without one a click comments. */
  tool?: Tool;
  /** Select: the elements under a spot now, smallest first. */
  under?(spot: Spot): Shown[];
  /** An element to outline (picked on the timeline). */
  outline?: Shown | null;
  /** Draw: a stroke starts (the picture pauses), and the drawing so far once a stroke ends. */
  onDrawStart?(): void;
  onDraw?(marks: Marks): void;
  children?: ReactNode;
}) {
  const [box, size] = useBoxSize<HTMLDivElement>();
  const order = orderNotes(props.all);
  const tool = props.tool ?? "comment";
  const [hover, setHover] = useState<Shown | null>(null);
  const [stroke, setStroke] = useState<[number, number][] | null>(null);
  const cycle = useRef<{ x: number; y: number; i: number } | null>(null);
  const frame = fitted(size, props.media);

  /** The spot under a pointer (0..1 of the picture), or null on the bars. */
  const spotOf = (e: { clientX: number; clientY: number }, clamp = false): Spot | null => {
    if (!box.current) return null;
    // The box as drawn on screen (it may be zoomed), not its own size.
    const r = box.current.getBoundingClientRect();
    const f = fitted({ width: r.width, height: r.height }, props.media);
    const at = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (clamp) return { x: Math.min(1, Math.max(0, (at.x - f.left) / f.width)), y: Math.min(1, Math.max(0, (at.y - f.top) / f.height)) };
    return spotAt(at, { width: r.width, height: r.height }, props.media);
  };
  const pickUnder = (spot: Spot, next: boolean): Shown | null => {
    const list = props.under?.(spot) ?? [];
    if (!list.length) return null;
    const last = cycle.current;
    const same = !!last && Math.abs(last.x - spot.x) < 0.01 && Math.abs(last.y - spot.y) < 0.01;
    const i = next ? (same ? (last!.i + 1) % list.length : 0) : same ? last!.i % list.length : 0;
    if (next) cycle.current = { ...spot, i };
    return list[i];
  };
  useEffect(() => {
    if (!props.enabled || tool !== "select") setHover(null);
  }, [props.enabled, tool]);

  const drawing = props.pending?.marks ?? [];
  const pendingOutline = props.pending?.element && tool === "select" && !drawing.length ? (props.under?.({ x: props.pending.x, y: props.pending.y }).find((e) => e.id === props.pending!.element!.id) ?? null) : null;
  const outlined = (hover ? [hover] : []).concat(pendingOutline && pendingOutline.id !== hover?.id ? [pendingOutline] : []).concat(props.outline && props.outline.id !== hover?.id && props.outline.id !== pendingOutline?.id ? [props.outline] : []);
  const label = hover ?? pendingOutline;

  return (
    <div
      ref={box}
      className="med-notes"
      data-enabled={props.enabled || undefined}
      data-tool={props.enabled ? tool : undefined}
      onPointerDown={(e) => {
        if (!props.enabled || tool !== "draw" || e.button !== 0) return;
        const spot = spotOf(e);
        if (!spot) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        props.onDrawStart?.();
        setStroke([[spot.x, spot.y]]);
      }}
      onPointerMove={(e) => {
        if (!props.enabled) return;
        if (tool === "draw" && stroke) {
          const spot = spotOf(e, true);
          if (spot) setStroke([...stroke, [spot.x, spot.y]]);
        } else if (tool === "select") {
          const spot = spotOf(e);
          setHover(spot ? pickUnder(spot, false) : null);
        }
      }}
      onPointerUp={() => {
        if (tool !== "draw" || !stroke) return;
        const kept = thin(stroke);
        setStroke(null);
        // A tap is a dot; keep it as a short stroke so it still shows where.
        const line = kept.length > 1 ? kept : kept.length === 1 ? [kept[0], [kept[0][0] + 0.002, kept[0][1] + 0.002] as [number, number]] : [];
        if (line.length) props.onDraw?.([...drawing, line]);
      }}
      onPointerLeave={() => setHover(null)}
      onClick={(e) => {
        if (!props.enabled || tool === "draw") return;
        const spot = spotOf(e);
        if (!spot) return;
        if (tool === "select") {
          const picked = pickUnder(spot, true);
          setHover(picked);
          props.onPick(spot, picked);
        } else props.onPick(spot);
      }}
    >
      {props.children}
      {size.width > 0 && (
        <svg className="med-notes-svg" style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }} viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
          {outlined.map((el) => (
            <rect key={el.id} className="med-outline" data-hover={el.id === hover?.id || undefined} x={el.box[0]} y={el.box[1]} width={el.box[2]} height={el.box[3]} vectorEffect="non-scaling-stroke" />
          ))}
          {props.shown.map((n) =>
            (n.marks ?? []).map((s, i) => <path key={`${n.id}-${i}`} className="med-mark" data-state={n.state} d={path(s)} vectorEffect="non-scaling-stroke" />),
          )}
          {drawing.map((s, i) => (
            <path key={`p-${i}`} className="med-mark is-pending" d={path(s)} vectorEffect="non-scaling-stroke" />
          ))}
          {stroke && <path className="med-mark is-pending" d={path(stroke)} vectorEffect="non-scaling-stroke" />}
        </svg>
      )}
      {label && size.width > 0 && (
        <span className="med-outline-label" style={{ left: frame.left + label.box[0] * frame.width, top: frame.top + label.box[1] * frame.height }}>
          {label.label}
        </span>
      )}
      {props.shown.map((note) => {
        const p = pinAt(note, size, props.media);
        return (
          <button
            key={note.id}
            type="button"
            tabIndex={-1}
            className="med-pin"
            data-state={note.state}
            style={{ left: p.x, top: p.y }}
            title={note.text}
            aria-label={`Note ${order.indexOf(note) + 1}: ${note.text}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              props.onPickNote(note);
            }}
          >
            {order.indexOf(note) + 1}
          </button>
        );
      })}
      {props.pending &&
        !props.pending.edit &&
        !props.pending.marks?.length &&
        props.pending.to == null &&
        (() => {
          const p = pinAt(props.pending, size, props.media);
          return (
            <span className="med-pin is-pending" style={{ left: p.x, top: p.y }} aria-hidden>
              +
            </span>
          );
        })()}
    </div>
  );
}

/** Where a note is, in words: "0:02.4 – 0:05.0 · Title · Drawing". */
export function whereWords(n: Pick<Note, "at" | "to" | "marks" | "edit"> & { element: string | null }, label?: (id: string) => string): string {
  const parts: string[] = [];
  if (n.edit) parts.push(editLabel(n.edit, n.at, label?.(n.edit.element) ?? n.edit.element));
  else {
    if (n.at !== null && n.to != null) parts.push(`${clock(n.at, true)} – ${clock(n.to, true)}`);
    else parts.push(n.at !== null ? clock(n.at, true) : "Picture");
    if (n.element) parts.push(label?.(n.element) ?? n.element);
    if (marksBox(n.marks)) parts.push("Drawing");
  }
  return parts.join(" · ");
}

export function NotesPanel(props: {
  notes: readonly Note[];
  pending: Pending | null;
  /** Why notes cannot be written now, or "" when they can. */
  blocked: string;
  /** What a click does, for the empty state ("Pause and click on the picture"). */
  hint: string;
  busy: boolean;
  onAdd(text: string): Promise<boolean>;
  onCancel(): void;
  onJump(note: Note): void;
  focusNote: string | null;
  /** The element's name for an id (the render report's label). */
  label?(id: string): string;
  /** Change or remove a note not yet sent back; reopen one the maker marked. */
  onChange?(note: Note, text: string): Promise<boolean>;
  onRemove?(note: Note): void;
  onReopen?(note: Note): void;
  /** Whether notes on this version can still be changed (it is the newest and takes notes). */
  canEdit?: boolean;
  /** Whether marked notes can be reopened (the newest version takes notes). */
  canReopen?: boolean;
  /** Send the open notes back (shown under the list when there are any). */
  onSend?(): void;
  noteBusy?(note: Note): boolean;
}) {
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const list = orderNotes(props.notes);
  const drafts = list.filter(isDraft).length;
  const pending = props.pending;
  // A hand edit says what to do on its own; words are optional.
  const optional = !!pending?.edit;
  useEffect(() => {
    if (pending) box.current?.focus({ preventScroll: true });
    else setText("");
  }, [pending]);
  const add = async () => {
    if ((!text.trim() && !optional) || props.busy) return;
    if (await props.onAdd(text.trim())) setText("");
  };
  const save = async (note: Note) => {
    if (!editing || !editing.text.trim()) return;
    if (await props.onChange?.(note, editing.text.trim())) setEditing(null);
  };
  return (
    <section className="med-notes-panel" aria-label="Comments">
      <header className="med-side-head">
        <h3>Comments</h3>
        <span className="med-quiet">{props.notes.length ? `${props.notes.length} ${props.notes.length === 1 ? "comment" : "comments"}${drafts ? `, ${drafts} to send` : ""}` : "None yet"}</span>
      </header>
      {pending ? (
        <form
          className="med-note-new"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <p className="med-note-where">
            {whereWords({ at: pending.at, to: pending.to, marks: pending.marks, edit: pending.edit, element: pending.element?.id ?? null }, (id) => (id === pending.element?.id ? pending.element.label : (props.label?.(id) ?? id)))}
          </p>
          <textarea
            ref={box}
            rows={3}
            value={text}
            maxLength={1000}
            placeholder={optional ? "Anything to add? (optional)" : pending.marks?.length ? "What should change in what you drew?" : pending.to != null ? "What should change in this part?" : "What should change here?"}
            aria-label="Your note"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void add();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                props.onCancel();
              }
            }}
          />
          {pending.marks?.length ? <p className="med-quiet med-note-tip">Keep drawing to add strokes to this drawing.</p> : null}
          <div className="med-review-foot is-end">
            <button type="button" className="med-btn" onClick={props.onCancel}>
              Cancel
            </button>
            <button type="submit" className="med-btn is-dark" disabled={(!text.trim() && !optional) || props.busy}>
              Add note
            </button>
          </div>
        </form>
      ) : (
        <p className="med-quiet med-note-hint">{props.blocked || props.hint}</p>
      )}
      {list.length > 0 && (
        <ol className="med-note-list">
          {list.map((note, i) => {
            const draft = isDraft(note) && !!props.canEdit;
            const busy = props.noteBusy?.(note) ?? false;
            const isEditing = editing?.id === note.id;
            return (
              <li key={note.id} className="med-note-row" data-focused={note.id === props.focusNote || undefined}>
                <button type="button" tabIndex={-1} className="med-note" onClick={() => props.onJump(note)}>
                  <span className="med-note-num" data-state={note.state}>
                    {i + 1}
                  </span>
                  <span className="med-note-body">
                    <span className="med-note-meta">
                      {whereWords(note, props.label)}
                      <span className="med-badge" data-state={note.versionId && note.state === "open" ? "commented" : note.state}>
                        {noteStateWord(note)}
                      </span>
                      {note.reopens && <span className="med-badge" data-tone="warn">Reopened</span>}
                    </span>
                    {!isEditing && !(note.edit && note.text === editLabel(note.edit, note.at, props.label?.(note.edit.element) ?? note.edit.element)) && <span className="med-note-text">{note.text}</span>}
                    {note.reply && <span className="med-note-reply">{note.reply}</span>}
                  </span>
                </button>
                {isEditing ? (
                  <form
                    className="med-note-edit"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void save(note);
                    }}
                  >
                    <textarea
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      rows={3}
                      value={editing.text}
                      maxLength={1000}
                      aria-label="Change the note"
                      onChange={(e) => setEditing({ id: note.id, text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void save(note);
                        }
                        if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          setEditing(null);
                        }
                      }}
                    />
                    <div className="med-review-foot is-end">
                      <button type="button" className="med-btn" onClick={() => setEditing(null)}>
                        Cancel
                      </button>
                      <button type="submit" className="med-btn is-dark" disabled={!editing.text.trim() || busy}>
                        Save
                      </button>
                    </div>
                  </form>
                ) : draft ? (
                  <span className="med-note-actions">
                    <button type="button" tabIndex={-1} className="med-iconbtn" aria-label="Change the note" title="Change" disabled={busy} onClick={() => setEditing({ id: note.id, text: note.text })}>
                      <Icon name="pencil" size={14} />
                    </button>
                    <button type="button" tabIndex={-1} className="med-iconbtn" aria-label="Remove the note" title="Remove" disabled={busy} onClick={() => props.onRemove?.(note)}>
                      <Icon name="trash" size={14} />
                    </button>
                  </span>
                ) : note.versionId && note.state !== "open" && props.canReopen && props.onReopen ? (
                  <span className="med-note-actions is-wide">
                    <button type="button" tabIndex={-1} className="med-btn is-small" disabled={busy} title="Not fixed: put it on the newest version again" onClick={() => props.onReopen?.(note)}>
                      <Icon name="restart" size={14} /> Reopen
                    </button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
      {drafts > 0 && props.onSend && props.canEdit && (
        <button type="button" tabIndex={-1} className="med-btn is-dark med-send-all" onClick={props.onSend}>
          <Icon name="sendBack" /> Send {drafts} {drafts === 1 ? "comment" : "comments"} back
        </button>
      )}
    </section>
  );
}
