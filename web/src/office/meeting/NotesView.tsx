// The meeting notes, drawn as a meeting summary (spec meeting-notes): a kicker and the title, the
// meeting's line (when, how long, who wrote them), the summary in a lead card, three key numbers,
// the decisions as a ticked list, the action items with their owner and due date, and who came.
// Used by the card people get at the end (NotesCard.tsx) and by a past meeting's record
// (PastMeetings.tsx). For the host, with the record's action items, each item has "Make a task":
// pick one of the host's agents, read what it will get, then Send (one item at a time).

import { useMemo, useState } from "react";
import { useAgentAvatars } from "../hub/avatars";
import { Face } from "../hub/Face";
import { useHub } from "../hub/hubStore";
import { type ActionItem, meetingBackend, type MeetingRecord } from "./meetingBackend";
import { inlineRuns, type NoteAction, noteSections } from "./notesData";
import "./notes.css";

type Props = {
  title: string;
  markdown: string;
  by: string;
  at: number;
  /** How long the meeting ran, in words ("32 min"), when known. */
  length?: string;
  people?: string[];
  /** Host: the record's items (with their tasks) and the meeting, for Make a task. */
  record?: MeetingRecord | null;
  onRecord?: (r: MeetingRecord) => void;
};

function Rich({ text }: { text: string }) {
  return (
    <>
      {inlineRuns(text).map((r, i) => (r.kind === "bold" ? <b key={i}>{r.text}</b> : r.kind === "code" ? <code key={i}>{r.text}</code> : <span key={i}>{r.text}</span>))}
    </>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?";

export const whenLine = (at: number): string => new Date(at).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function lengthOf(startedAt: number, endedAt: number | null): string {
  const mins = Math.max(1, Math.round(((endedAt ?? startedAt) - startedAt) / 60));
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, "0")} min`;
}

export function NotesView({ title, markdown, by, at, length, people = [], record, onRecord }: Props) {
  const s = useMemo(() => noteSections(markdown), [markdown]);
  // The record's items carry their tasks; the Markdown's are the same items in the same order.
  const items: (NoteAction & Partial<ActionItem>)[] = record?.notes?.actions.length ? record.notes.actions : s.actions;
  return (
    <article className="mn">
      <header className="mn-head">
        <span className="mn-kicker">Meeting notes</span>
        <h2 className="mn-title">{title}</h2>
        <p className="mn-meta">
          <span>{whenLine(at)}</span>
          {length && <span>{length}</span>}
          {people.length > 0 && <span>{people.length === 1 ? "1 person" : `${people.length} people`}</span>}
          <span>{by ? `Written by ${by}` : "From the meeting's record"}</span>
        </p>
      </header>

      <section className="mn-lead" aria-label="Summary">
        <h3>Summary</h3>
        {s.summary.length ? (
          s.summary.map((p, i) => (
            <p key={i}>
              <Rich text={p} />
            </p>
          ))
        ) : (
          <p className="mn-none">No summary was written.</p>
        )}
      </section>

      <div className="mn-stats">
        <div className="mn-stat">
          <span>Decisions</span>
          <b>{s.decisions.length}</b>
        </div>
        <div className="mn-stat">
          <span>Action items</span>
          <b>{items.length}</b>
        </div>
        <div className="mn-stat">
          <span>People</span>
          <b>{people.length || "–"}</b>
        </div>
      </div>

      <section className="mn-sec" aria-label="Decisions">
        <h3>Decisions</h3>
        {s.decisions.length ? (
          <ul className="mn-decisions">
            {s.decisions.map((d, i) => (
              <li key={i}>
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
                  <circle cx="8" cy="8" r="8" className="mn-tick-bg" />
                  <path d="M4.6 8.3 7 10.6l4.4-4.9" className="mn-tick" />
                </svg>
                <span>
                  <Rich text={d} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mn-none">Nothing was decided.</p>
        )}
      </section>

      <section className="mn-sec" aria-label="Action items">
        <div className="mn-sec-head">
          <h3>Action items</h3>
          {record?.notes && items.length > 0 && <span className="mn-hint">Make a task sends one item to one of your agents, after you check it.</span>}
        </div>
        {items.length ? <Actions items={items} title={title} record={record ?? null} onRecord={onRecord} /> : <p className="mn-none">Nothing was assigned.</p>}
      </section>

      {people.length > 0 && (
        <section className="mn-sec" aria-label="Who came">
          <h3>Who came</h3>
          <ul className="mn-people">
            {people.map((p) => (
              <li key={p}>
                <i aria-hidden>{initials(p)}</i>
                {p}
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

function Actions({ items, title, record, onRecord }: { items: (NoteAction & Partial<ActionItem>)[]; title: string; record: MeetingRecord | null; onRecord?: (r: MeetingRecord) => void }) {
  const hub = useHub();
  const avatarOf = useAgentAvatars();
  const agents = useMemo(() => [...hub.data.agents].sort((a, b) => a.name.localeCompare(b.name)), [hub.data.agents]);
  // One item at a time: the one being made into a task, the agent picked, and the call.
  const [open, setOpen] = useState<number | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canTask = !!record?.notes && hub.status.source === "backend";
  const agent = agents.find((a) => a.id === pick) ?? null;

  const send = async (n: number) => {
    if (!record || !agent) return;
    setBusy(true);
    setError(null);
    try {
      const next = await meetingBackend.task(record.id, n, agent.id);
      if (next) onRecord?.(next);
      setOpen(null);
      setPick(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The task was not sent.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ol className="mn-actions">
      {items.map((a) => {
        const sent = !!a.taskAgentId;
        const opened = open === a.n;
        return (
          <li key={a.n} className="mn-action" data-open={opened || undefined}>
            <div className="mn-action-row">
              <span className="mn-num">{a.n}</span>
              <div className="mn-action-text">
                <p>
                  <Rich text={a.text} />
                </p>
                <div className="mn-action-meta">
                  <span className="mn-owner">{a.owner || "No owner"}</span>
                  <span className="mn-due">
                    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                      <rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
                      <path d="M2 6.5h12M5.5 1.8v2.4M10.5 1.8v2.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                    </svg>
                    {a.due || "No date"}
                  </span>
                  {a.done && <span className="hub-state" data-state="working">Done</span>}
                </div>
              </div>
              {canTask &&
                (sent ? (
                  <span className="hub-state mn-sent" data-state="working" title={a.taskAt ? `Sent ${new Date(a.taskAt * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : undefined}>
                    Task for {a.taskAgentName || "an agent"}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="pf-btn-soft mn-task-btn"
                    tabIndex={-1}
                    disabled={(open !== null && !opened) || busy}
                    onClick={() => {
                      setOpen(opened ? null : a.n);
                      setPick(null);
                      setError(null);
                    }}
                  >
                    {opened ? "Cancel" : "Make a task"}
                  </button>
                ))}
            </div>
            {opened && (
              <div className="mn-task">
                <span className="mn-task-label">Send to</span>
                {agents.length === 0 ? (
                  <p className="mn-none">No agents yet. Hire one from the tablet's Home.</p>
                ) : (
                  <div className="mn-task-agents" role="radiogroup" aria-label="Send to">
                    {agents.map((g) => (
                      <button key={g.id} type="button" role="radio" aria-checked={pick === g.id} className="mn-agent" tabIndex={-1} onClick={() => setPick(g.id)}>
                        <Face avatar={avatarOf(g)} size="sm" />
                        {g.name}
                      </button>
                    ))}
                  </div>
                )}
                {agent && (
                  <div className="mn-task-preview">
                    <span className="mn-task-label">{agent.name} gets this in their chat</span>
                    <p>
                      An action item from the meeting "{title}"{a.owner ? ` (${a.owner} owns it)` : ""}: {a.text}.{a.due ? ` Due: ${a.due}.` : ""} Please take it on as a task.
                    </p>
                  </div>
                )}
                {error && (
                  <p className="mn-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="mn-task-foot">
                  <button type="button" className="pf-btn-soft" tabIndex={-1} onClick={() => setOpen(null)}>
                    Cancel
                  </button>
                  <button type="button" className="pf-btn pf-accent" tabIndex={-1} disabled={!agent || busy} onClick={() => void send(a.n)}>
                    {busy ? "Sending…" : agent ? `Send to ${agent.name}` : "Choose an agent"}
                  </button>
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
