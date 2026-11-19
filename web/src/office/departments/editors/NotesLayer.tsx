// Pins over a picture, and the notes beside it.
//
// `NotesLayer` lies over the media's box: a click on the picture (not on the bars around it)
// picks a spot for a new note, and the notes of this moment show as numbered pins. `NotesPanel`
// lists every note of the version on screen in reading order, each jumping to its moment, and holds
// the box where a new note is written.

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Note } from "../types";
import { clock } from "../work";
import { NOTE_STATE_WORD, notesLine, orderNotes, pinAt, spotAt } from "./notes";

export type Spot = { x: number; y: number };
/** A note being written: its moment, spot, the element under it, and (games) the page's own picture. */
export type Pending = { at: number | null; x: number; y: number; element: { id: string; label: string } | null; still?: string };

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

export function NotesLayer(props: {
  media: { width: number; height: number };
  /** Every note of the version, for numbering. */
  all: readonly Note[];
  /** The notes to pin right now. */
  shown: readonly Note[];
  pending: Pending | null;
  /** False while the picture cannot take a note (being made, or an old version). */
  enabled: boolean;
  onPick(spot: Spot): void;
  onPickNote(note: Note): void;
  children?: ReactNode;
}) {
  const [box, size] = useBoxSize<HTMLDivElement>();
  const order = orderNotes(props.all);
  return (
    <div
      ref={box}
      className="med-notes"
      data-enabled={props.enabled || undefined}
      onClick={(e) => {
        if (!props.enabled || !box.current) return;
        // The box as drawn on screen (it may be zoomed), not its own size.
        const r = box.current.getBoundingClientRect();
        const spot = spotAt({ x: e.clientX - r.left, y: e.clientY - r.top }, { width: r.width, height: r.height }, props.media);
        if (spot) props.onPick(spot);
      }}
    >
      {props.children}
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
}) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const list = orderNotes(props.notes);
  useEffect(() => {
    if (props.pending) box.current?.focus({ preventScroll: true });
    else setText("");
  }, [props.pending]);
  const add = async () => {
    if (!text.trim() || props.busy) return;
    if (await props.onAdd(text.trim())) setText("");
  };
  return (
    <section className="med-notes-panel" aria-label="Notes">
      <header className="med-side-head">
        <h3>Notes</h3>
        <span className="med-quiet">{notesLine(props.notes)}</span>
      </header>
      {props.pending ? (
        <form
          className="med-note-new"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <p className="med-note-where">
            {props.pending.at !== null ? `At ${clock(props.pending.at, true)}` : "On the picture"}
            {props.pending.element ? ` · ${props.pending.element.label}` : ""}
          </p>
          <textarea
            ref={box}
            rows={3}
            value={text}
            maxLength={1000}
            placeholder="What should change here?"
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
          <div className="med-review-foot is-end">
            <button type="button" className="med-btn" onClick={props.onCancel}>
              Cancel
            </button>
            <button type="submit" className="med-btn is-dark" disabled={!text.trim() || props.busy}>
              Add note
            </button>
          </div>
        </form>
      ) : (
        <p className="med-quiet med-note-hint">{props.blocked || props.hint}</p>
      )}
      {list.length > 0 && (
        <ol className="med-note-list">
          {list.map((note, i) => (
            <li key={note.id}>
              <button type="button" tabIndex={-1} className="med-note" data-focused={note.id === props.focusNote || undefined} onClick={() => props.onJump(note)}>
                <span className="med-note-num" data-state={note.state}>
                  {i + 1}
                </span>
                <span className="med-note-body">
                  <span className="med-note-meta">
                    {note.at !== null ? clock(note.at, true) : "Picture"}
                    {note.element ? ` · ${note.element}` : ""}
                    <span className="med-badge" data-state={note.state}>
                      {NOTE_STATE_WORD[note.state]}
                    </span>
                  </span>
                  <span className="med-note-text">{note.text}</span>
                  {note.reply && <span className="med-note-reply">{note.reply}</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
