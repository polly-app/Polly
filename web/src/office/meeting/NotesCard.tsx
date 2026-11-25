// The end of a meeting with an agent, on the HUD (spec meeting-notes), for everyone present when
// the host ended it:
//  - waiting: a card at the top, "Ava is writing the notes", a bar for the wait (up to 60 s) and
//    "You can walk away. The notes open here." People may leave meanwhile.
//  - ready: the notes as a meeting summary over the world (NotesView.tsx), with Download
//    Markdown, for the host Open in Spaces and each action item's Make a task, and Close (Esc).
//  - Hide folds either into a small card top right, so the notes stay a click away.
// Also here: the live captions over the dock while the host turned them on (LiveCaptions).

import { useEffect, useState } from "react";
import { NOTES_WAIT_MS } from "../../shared/net";
import { releaseMouse } from "../explore/input";
import { hubStore } from "../hub/hubStore";
import { spaceUi } from "../spaces/spaceUi";
import { useMeeting } from "./meetingStore";
import { downloadNotes } from "./notesData";
import { liveLines, notesStore, useNotes } from "./notesStore";
import { lengthOf, NotesView } from "./NotesView";
import { personColour } from "./personColour";
import "./notes.css";

function useNow(on: boolean, every = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [on, every]);
  return now;
}

const PenGlyph = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 4.5h9.5L19 9v10.5H5z" />
    <path d="M14.5 4.5V9H19M8.5 13h7M8.5 16.5h4.5" />
  </svg>
);

const CloseGlyph = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
    <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

/** Waiting for the notes: the agent's name, a bar for the 60 s, and what happens next. */
function Waiting() {
  const n = useNotes();
  const w = n.waitingFor!;
  const now = useNow(true);
  const gone = now - w.since;
  const late = gone > NOTES_WAIT_MS + 8000;
  const left = Math.max(0, Math.ceil((NOTES_WAIT_MS - gone) / 1000));
  if (n.folded) return <Folded title={w.title} line={late ? "The notes did not come" : `${w.agent} is writing the notes`} />;
  return (
    <div className="mn-wait" role="status" aria-live="polite">
      <span className="mn-wait-icon">
        <PenGlyph />
      </span>
      <div className="mn-wait-text">
        <span className="mn-wait-kicker">Meeting ended · {w.title}</span>
        <b>{late ? "The notes did not come in time" : `${w.agent} is writing the notes`}</b>
        <small>{late ? "The host keeps the meeting's record and can share the notes later." : left > 0 ? "You can walk away. The notes open here when they're ready." : "Almost there. The notes open here any moment."}</small>
        {!late && (
          <span className="mn-bar" aria-hidden>
            <span style={{ width: `${Math.min(100, (gone / NOTES_WAIT_MS) * 100)}%` }} />
          </span>
        )}
      </div>
      <button type="button" className="mt-btn" tabIndex={-1} onClick={() => (late ? notesStore.set({ waitingFor: null }) : notesStore.set({ folded: true }))}>
        {late ? "Close" : "Hide"}
      </button>
    </div>
  );
}

function Folded({ title, line }: { title: string; line: string }) {
  return (
    <div className="mt-card mn-folded">
      <div className="mt-card-body">
        <span className="mn-wait-icon is-small">
          <PenGlyph />
        </span>
        <div className="mt-card-text">
          <span className="mt-card-kicker">Meeting notes</span>
          <p className="mt-card-title">{title}</p>
          <p className="mt-card-meta">{line}</p>
        </div>
      </div>
      <div className="mt-card-actions">
        <button type="button" className="mt-btn is-primary" tabIndex={-1} onClick={() => notesStore.set({ folded: false })}>
          Open
        </button>
      </div>
    </div>
  );
}

/** The notes, ready. */
function Ready() {
  const n = useNotes();
  const notes = n.notes!;
  const rec = n.record && n.record.id === notes.meetingId ? n.record : null;
  const host = !!rec && hubStore.get().status.source === "backend";
  const people = rec?.came.map((p) => p.name) ?? notes.people;
  // A dialog over the world: the mouse is free to use it, Esc closes it.
  useEffect(() => {
    if (n.folded) return;
    releaseMouse(true);
    const key = (e: KeyboardEvent) => {
      if (e.code !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      notesStore.set({ folded: true });
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [n.folded]);
  if (n.folded) return <Folded title={notes.title} line={`Ready${notes.by ? ` · by ${notes.by}` : ""}`} />;
  const meta = { at: rec?.startedAt ? rec.startedAt * 1000 : notes.startedAt || notes.at, by: notes.by, people };
  return (
    <div className="mn-scrim" onPointerDown={(e) => e.target === e.currentTarget && notesStore.set({ folded: true })}>
      <div className="mn-sheet" role="dialog" aria-label={`Meeting notes: ${notes.title}`}>
        <button type="button" className="mn-close" tabIndex={-1} aria-label="Close" title="Close (Esc)" onClick={() => notesStore.set({ folded: true })}>
          <CloseGlyph />
        </button>
        <div className="mn-sheet-body">
          <NotesView
            title={notes.title}
            markdown={notes.markdown}
            by={notes.by}
            at={meta.at}
            length={rec ? lengthOf(rec.startedAt, rec.endedAt) : notes.startedAt ? lengthOf(notes.startedAt / 1000, notes.at / 1000) : undefined}
            people={people}
            record={host ? rec : null}
            onRecord={(r) => notesStore.set({ record: r })}
          />
        </div>
        <footer className="mn-sheet-foot">
          <span className="mn-foot-note">{host ? "Kept in your Spaces and in Past meetings." : "Only you see this copy. Download it to keep it."}</span>
          <button type="button" className="pf-btn-soft" tabIndex={-1} onClick={() => notesStore.set({ notes: null, record: null })}>
            Close
          </button>
          {host && rec?.notes?.spaceId && (
            <button
              type="button"
              className="pf-btn-soft"
              tabIndex={-1}
              onClick={() => {
                notesStore.set({ folded: true });
                spaceUi.openSpace(rec.notes!.spaceId!);
              }}
            >
              Open in Spaces
            </button>
          )}
          <button type="button" className="pf-btn pf-accent" tabIndex={-1} onClick={() => downloadNotes(notes.title, notes.markdown, meta)}>
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M8 2.5v8M4.8 7.6 8 10.8l3.2-3.2M3 13.5h10" />
            </svg>
            Download Markdown
          </button>
        </footer>
      </div>
    </div>
  );
}

export function NotesCard() {
  const n = useNotes();
  if (n.notes) return <Ready />;
  if (n.waitingFor) return <Waiting />;
  return null;
}

/** Live captions over the dock, while the host turned them on for everyone. */
export function LiveCaptions() {
  const m = useMeeting();
  const n = useNotes();
  const on = !!m.view?.liveCaptions && !!m.view.transcript && m.view.endingAt === null && n.meetingId === m.view.id;
  const now = useNow(on, 1000);
  if (!on) return null;
  const lines = liveLines(n.captions, now);
  if (!lines.length) return null;
  return (
    <div className="mn-captions" aria-live="polite" aria-label="Live captions">
      {lines.map((c, i) => (
        <p key={`${c.at}-${i}`}>
          <b style={{ "--mt-person": personColour(c.speaker) } as React.CSSProperties}>{c.name}</b>
          {c.text}
        </p>
      ))}
    </div>
  );
}
