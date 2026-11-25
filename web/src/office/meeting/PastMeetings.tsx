// Past meetings in the tablet's Meetings section (spec meeting-notes), from this page's own
// backend (the host's meeting records; a browser without one shows nothing):
//  - the list: a date tile, the title, when, how long and who came, the numbers of decisions and
//    action items, and Notes when there are some
//  - a record: back, the title and its line, then Notes (the meeting summary, with Make a task
//    and Open in Spaces), Transcript, Chat, Boards (each page, as it was) and Brief (goal, agenda,
//    what was attached), and Delete record behind a confirm (the notes space stays in Spaces)

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHub } from "../hub/hubStore";
import { SpaceFrame } from "../spaces/SpaceFrame";
import { spaceUi } from "../spaces/spaceUi";
import { meetingBackend, type MeetingRecord, type PastMeeting } from "./meetingBackend";
import { downloadNotes } from "./notesData";
import { useNotes } from "./notesStore";
import { lengthOf, NotesView } from "./NotesView";
import "./notes.css";

const MONTH = (at: number) => new Date(at * 1000).toLocaleDateString([], { month: "short" });
const DAY = (at: number) => new Date(at * 1000).getDate();
const when = (at: number) => new Date(at * 1000).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const clock = (at: number) => new Date(at * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function names(people: string[]): string {
  if (people.length === 0) return "Nobody came";
  if (people.length <= 3) return people.join(", ");
  return `${people.slice(0, 2).join(", ")} and ${people.length - 2} more`;
}

/** The list, then a record when one is opened. */
export function PastMeetings() {
  const hub = useHub();
  const backend = hub.status.source === "backend";
  const notes = useNotes();
  const [list, setList] = useState<PastMeeting[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    meetingBackend
      .past()
      .then((l) => {
        setList(l);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Past meetings did not load."));
  }, []);
  // Again when a meeting's notes come in (it just ended) or a record changed.
  useEffect(() => {
    if (backend) load();
  }, [backend, load, notes.record?.id, notes.notes?.at]);
  if (!backend) return null;
  if (open) return <PastRecord id={open} onBack={() => setOpen(null)} onGone={() => (setOpen(null), load())} />;
  return (
    <>
      <div className="mt-group-head">
        <h3>Past meetings</h3>
        <span className="mt-quiet">{list === null ? "" : list.length === 0 ? "None yet" : `${list.length} kept on this Mac`}</span>
      </div>
      <div className="mt-group">
        {error && (
          <div className="mt-row mt-row-quiet">
            <span className="mt-row-text">
              <small>{error}</small>
            </span>
          </div>
        )}
        {list !== null && list.length === 0 && !error && (
          <div className="mt-row mt-row-quiet">
            <span className="mt-row-text">
              <small>Meetings you host are kept here when they end: the notes, transcript, chat and boards.</small>
            </span>
          </div>
        )}
        {list?.map((p) => (
          <button key={p.id} type="button" className="mp-row" tabIndex={-1} onClick={() => setOpen(p.id)}>
            <span className="mp-date" aria-hidden>
              <small>{MONTH(p.startedAt)}</small>
              <b>{DAY(p.startedAt)}</b>
            </span>
            <span className="mp-text">
              <b>{p.title}</b>
              <small>
                {when(p.startedAt)} · {lengthOf(p.startedAt, p.endedAt)} · {names(p.people)}
              </small>
            </span>
            <span className="mp-counts">
              {p.notesSpaceId || p.summary ? (
                <>
                  {p.actions > 0 && <span className="mt-quiet">{p.actions === 1 ? "1 action item" : `${p.actions} action items`}</span>}
                  <span className="hub-state mp-notes">Notes</span>
                </>
              ) : (
                <span className="mt-quiet">No notes</span>
              )}
            </span>
            <svg className="mp-chev" viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ))}
      </div>
    </>
  );
}

type Tab = "notes" | "transcript" | "chat" | "boards" | "brief";

function PastRecord({ id, onBack, onGone }: { id: string; onBack: () => void; onGone: () => void }) {
  const [rec, setRec] = useState<MeetingRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("notes");
  const [sure, setSure] = useState(false);
  // Opened under the start form: the record comes into view.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (rec) top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [rec?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true;
    meetingBackend
      .record(id)
      .then((r) => live && setRec(r))
      .catch((e) => live && setError(e instanceof Error ? e.message : "The record did not load."));
    return () => {
      live = false;
    };
  }, [id]);

  const back = (
    <button type="button" className="mp-back" tabIndex={-1} onClick={onBack}>
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
        <path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Past meetings
    </button>
  );
  if (error || !rec)
    return (
      <div className="mp-record">
        {back}
        <p className="mt-quiet">{error ?? "Loading the record…"}</p>
      </div>
    );

  const people = rec.came.map((p) => p.name);
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "notes", label: "Notes" },
    { id: "transcript", label: "Transcript", count: rec.transcript.length },
    { id: "chat", label: "Chat", count: rec.chat.length },
    { id: "boards", label: "Boards", count: rec.boardLog.length },
    { id: "brief", label: "Brief" },
  ];
  return (
    <div ref={top} className="mp-record">
      {back}
      <div className="mp-tabs" role="tablist" aria-label="Record">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="mp-tab" tabIndex={-1} onClick={() => setTab(t.id)}>
            {t.label}
            {t.count !== undefined && <small>{t.count}</small>}
          </button>
        ))}
      </div>

      {tab === "notes" &&
        (rec.notes ? (
          <>
            <NotesView title={rec.title || "Meeting"} markdown={rec.notes.markdown} by={rec.notes.by} at={rec.startedAt * 1000} length={lengthOf(rec.startedAt, rec.endedAt)} people={people} record={rec} onRecord={setRec} />
            <div className="mt-hero-actions">
              <button type="button" className="pf-btn pf-accent" tabIndex={-1} onClick={() => downloadNotes(rec.title || "Meeting", rec.notes!.markdown, { at: rec.startedAt * 1000, by: rec.notes!.by, people })}>
                Download Markdown
              </button>
              {rec.notes.spaceId && (
                <button type="button" className="pf-btn-soft" tabIndex={-1} onClick={() => spaceUi.openSpace(rec.notes!.spaceId!)}>
                  Open in Spaces
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="mt-quiet">This meeting has no notes: no agent was in it.</p>
        ))}

      {tab === "transcript" && <Lines empty="Nothing was captioned in this meeting." lines={rec.transcript.map((c) => ({ at: c.at, name: c.name, text: c.text, voice: false }))} />}
      {tab === "chat" && <Lines empty="Nobody wrote in the chat." lines={rec.chat.map((c) => ({ at: c.at, name: c.name, text: c.text, voice: c.voice }))} />}
      {tab === "boards" && <Boards rec={rec} />}
      {tab === "brief" && <Brief rec={rec} />}

      <div className="mt-danger mp-delete">
        {sure ? (
          <>
            <span>Delete this meeting's record? The transcript, chat and boards go. The notes space stays in Spaces.</span>
            <button type="button" className="pf-btn-soft" tabIndex={-1} onClick={() => setSure(false)}>
              Keep it
            </button>
            <button type="button" className="pf-btn pf-danger" tabIndex={-1} onClick={() => void meetingBackend.deleteRecord(rec.id).then(onGone, (e) => setError(e instanceof Error ? e.message : "Not deleted."))}>
              Delete record
            </button>
          </>
        ) : (
          <button type="button" className="pf-btn-soft mt-end" tabIndex={-1} onClick={() => setSure(true)}>
            Delete record
          </button>
        )}
      </div>
    </div>
  );
}

function Lines({ lines, empty }: { lines: { at: number; name: string; text: string; voice: boolean }[]; empty: string }) {
  if (!lines.length) return <p className="mt-quiet">{empty}</p>;
  return (
    <div className="mp-lines">
      {lines.map((l, i) => (
        <div key={i} className="mp-line">
          <time>{clock(l.at)}</time>
          <span>
            <b>{l.name}</b>
            {l.text}
            {l.voice && <span className="mt-line-spoken">Spoken</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

function Boards({ rec }: { rec: MeetingRecord }) {
  const [open, setOpen] = useState<string | null>(rec.boardLog[0]?.boardId ?? null);
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    setHtml(null);
    if (!open) return;
    let live = true;
    meetingBackend.board(rec.id, open).then(
      (h) => live && setHtml(h),
      () => live && setHtml(""),
    );
    return () => {
      live = false;
    };
  }, [rec.id, open]);
  const board = rec.boardLog.find((b) => b.boardId === open) ?? null;
  const doc = useMemo(() => (html ? { version: 1, html, state: {} } : null), [html]);
  if (!rec.boardLog.length) return <p className="mt-quiet">The agent put up no boards.</p>;
  return (
    <>
      <div className="mt-group">
        {rec.boardLog.map((b) => (
          <button key={b.boardId} type="button" className="mp-row" tabIndex={-1} data-on={b.boardId === open || undefined} onClick={() => setOpen(b.boardId)}>
            <span className="mt-screen-num" aria-hidden>
              {b.screen}
            </span>
            <span className="mp-text">
              <b>{b.title}</b>
              <small>
                Screen {b.screen} · {clock(b.at)}
              </small>
            </span>
            {b.boardId === open && <span className="hub-state" data-state="idle">Shown below</span>}
          </button>
        ))}
      </div>
      {board && <div className="mp-board-stage">{doc ? <SpaceFrame spaceId={board.boardId} doc={doc} title={board.title} surface="screen" saves={false} /> : <p className="mt-quiet">{html === "" ? "That board's page is gone." : "Loading…"}</p>}</div>}
    </>
  );
}

function Brief({ rec }: { rec: MeetingRecord }) {
  return (
    <div className="mt-group">
      <div className="mt-row">
        <span className="mt-row-text">
          <b>Goal</b>
          <small>{rec.goal || "No goal was set."}</small>
        </span>
      </div>
      <div className="mt-row">
        <span className="mt-row-text">
          <b>Agenda</b>
          <small>{rec.agenda.length ? rec.agenda.map((a, i) => `${i + 1}. ${a}`).join("   ") : "No agenda."}</small>
        </span>
      </div>
      <div className="mt-row">
        <span className="mt-row-text">
          <b>Attached</b>
          <small>{rec.attachments.length ? rec.attachments.map((a) => a.label).join(", ") : "Nothing was attached."}</small>
        </span>
      </div>
      <div className="mt-row">
        <span className="mt-row-text">
          <b>Agent</b>
          <small>{rec.agentName || rec.notes?.by || "No agent"}</small>
        </span>
      </div>
    </div>
  );
}
