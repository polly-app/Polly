// The meeting agent in the tablet's Meetings section (spec meeting-agent).
//
// The host:
//   Agent     bring one of their agents into the agent's seat (needs the Polly app, where agents
//             run), or take it out; who may ask it; whether it may make changes this meeting
//   Brief     title, goal and agenda, saved a moment after typing; title and agenda also go to the
//             room for the screens' picture
//   Context   what the agent may read: spaces, office or an agent's memory, files and folders on
//             this Mac, connected apps. Each removable. The meeting itself comes on its own.
//   Suggested notes from guests ("Suggest context"), to act on or ignore
//
// A guest sees the agent and how to ask it, and can suggest context with a note.

import { useEffect, useMemo, useRef, useState } from "react";
import { AGENDA_ITEM_MAX, AGENDA_MAX, SUGGEST_MAX } from "../../shared/net";
import { useAgentAvatars } from "../hub/avatars";
import type { Agent } from "../hub/contract";
import { Face } from "../hub/Face";
import { useHub } from "../hub/hubStore";
import { agentTagWords, policyLine } from "./agentRules";
import { agentRoom, useAgentRoom } from "./agentStore";
import { meetingApi } from "./meetingApi";
import { checkVoice, voiceFace } from "./agentVoiceHost";
import { type AttachmentKind, type ContextOption, meetingBackend, useMeetingRecord } from "./meetingBackend";
import { roleOf } from "./meetingRules";
import { useMeeting } from "./meetingStore";
import { useRoster } from "./useRoster";

const KIND_TABS: { kind: AttachmentKind; label: string }[] = [
  { kind: "space", label: "Spaces" },
  { kind: "memory", label: "Memory" },
  { kind: "files", label: "Files and folders" },
  { kind: "app", label: "Apps" },
];

export function AgentSections() {
  const m = useMeeting();
  const { me } = useRoster();
  if (!m.view) return null;
  return roleOf(m.view, me) === "host" ? <HostSections /> : <GuestSections />;
}

// --- The host --------------------------------------------------------------------------------

function HostSections() {
  const m = useMeeting();
  const rec = useMeetingRecord();
  const hub = useHub();
  const view = m.view!;
  const backend = hub.status.source === "backend";
  // The bridge opens the record; this page may show before it has.
  useEffect(() => {
    if (backend && rec.id !== view.id) void meetingBackend.open(view.id, view.title);
  }, [backend, rec.id, view.id, view.title]);
  return (
    <>
      <AgentGroup backend={backend} />
      {backend && rec.record && (
        <>
          <BriefGroup key={rec.record.id} />
          <ContextGroup />
          <SuggestionsGroup />
        </>
      )}
      {rec.error && (
        <p className="mt-brief-error" role="alert">
          {rec.error}
          <button type="button" className="mt-link" tabIndex={-1} onClick={() => meetingBackend.clearError()}>
            Dismiss
          </button>
        </p>
      )}
    </>
  );
}

function AgentGroup({ backend }: { backend: boolean }) {
  const m = useMeeting();
  const rec = useMeetingRecord();
  const hub = useHub();
  const avatarOf = useAgentAvatars();
  const [picking, setPicking] = useState(false);
  const view = m.view!;
  const face = view.agent;
  const record = rec.record;
  // Every agent of the host's, the Chief of Staff too: a meeting session is its own, so an agent
  // busy at its desk can still come.
  const agents = useMemo(() => [...hub.data.agents].sort((a, b) => a.name.localeCompare(b.name)), [hub.data.agents]);

  const bring = async (a: Agent) => {
    try {
      await meetingBackend.bring(a.id);
      // With its voice as the host's Settings allow (meeting-agent-voice).
      await checkVoice();
      meetingApi.bringAgent(voiceFace(a.name, avatarOf(a)));
      setPicking(false);
    } catch {
      // The error shows under the section.
    }
  };
  const remove = async () => {
    try {
      await meetingBackend.remove();
    } finally {
      meetingApi.bringAgent(null);
    }
  };

  return (
    <>
      <div className="mt-group-head">
        <h3>Agent</h3>
        {face && <span className="mt-quiet">In the agent's seat</span>}
      </div>
      <div className="mt-group">
        {!backend ? (
          <div className="mt-row mt-row-quiet" aria-disabled>
            <span className="mt-agent-empty" aria-hidden>
              <SeatGlyph />
            </span>
            <span className="mt-row-text">
              <b>Agents need the Polly app</b>
              <small>Your agents run on your Mac. Open this office in the Polly app to bring one in.</small>
            </span>
          </div>
        ) : face ? (
          <>
            <div className="mt-row mt-agent-row">
              <Face avatar={face.look} size="md" />
              <span className="mt-row-text">
                <b>
                  {face.name}
                  <span className="mt-tag">Agent</span>
                </b>
                <small data-busy={agentTagWords(face.words).busy || undefined} className="mt-agent-words">
                  {agentTagWords(face.words).text}
                  {record?.attachments.length ? ` · reads ${record.attachments.length} ${record.attachments.length === 1 ? "thing" : "things"} you attached` : " · reads only the meeting so far"}
                </small>
              </span>
              <button type="button" className="pf-btn-soft mt-small-btn" tabIndex={-1} disabled={rec.busy === "agent:remove"} onClick={() => void remove()}>
                {rec.busy === "agent:remove" ? "Removing…" : "Remove"}
              </button>
            </div>
            <div className="mt-row">
              <span className="mt-row-text">
                <b>Who can ask</b>
                <small>{policyLine(view.askPolicy, face.name)}</small>
              </span>
              <div className="mt-seg" role="radiogroup" aria-label="Who can ask the agent">
                {(["everyone", "host"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={view.askPolicy === p}
                    data-on={view.askPolicy === p || undefined}
                    tabIndex={-1}
                    onClick={() => {
                      meetingApi.setAskPolicy(p);
                      void meetingBackend.settings({ askPolicy: p }).catch(() => undefined);
                    }}
                  >
                    {p === "everyone" ? "Everyone" : "Only me"}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-row">
              <span className="mt-row-text">
                <b>Let the agent make changes</b>
                <small>{record?.allowChanges ? "It may ask to edit, run or send. You answer each ask in Needs you." : "Read only: it cannot edit files, run commands, send or buy anything."}</small>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={!!record?.allowChanges}
                aria-label="Let the agent make changes"
                className="mt-switch"
                tabIndex={-1}
                onClick={() => void meetingBackend.settings({ allowChanges: !record?.allowChanges }).catch(() => undefined)}
              >
                <span className="mt-switch-knob" />
              </button>
            </div>
          </>
        ) : picking ? (
          <>
            {agents.length === 0 && (
              <div className="mt-row mt-row-quiet">
                <span className="mt-row-text">
                  <small>No agents yet. Hire one from the tablet's Home.</small>
                </span>
              </div>
            )}
            {agents.map((a) => {
              const off = a.state === "offline";
              const busy = rec.busy === `agent:${a.id}`;
              return (
                <button key={a.id} type="button" className="mt-row mt-pick" tabIndex={-1} disabled={off || !!rec.busy} onClick={() => void bring(a)}>
                  <Face avatar={avatarOf(a)} size="sm" />
                  <span className="mt-row-text">
                    <b>{a.name}</b>
                    <small>{off ? (a.stateDetail ?? "Offline") : a.title || "Agent"}</small>
                  </span>
                  <span className={off ? "mt-quiet" : "mt-go"}>{busy ? "Bringing in…" : off ? "Offline" : "Bring in"}</span>
                </button>
              );
            })}
            <div className="mt-row mt-row-foot">
              <span className="mt-row-text">
                <small>It gets a fresh session for this meeting: its own chat and past work stay private.</small>
              </span>
              <button type="button" className="mt-link" tabIndex={-1} onClick={() => setPicking(false)}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <div className="mt-row">
            <span className="mt-agent-empty" aria-hidden>
              <SeatGlyph />
            </span>
            <span className="mt-row-text">
              <b>The agent's seat is free</b>
              <small>Bring one of your agents to answer asks and put boards on the screens.</small>
            </span>
            <button type="button" className="pf-btn pf-accent mt-small-btn" tabIndex={-1} onClick={() => setPicking(true)}>
              Bring an agent
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function BriefGroup() {
  const rec = useMeetingRecord();
  const record = rec.record!;
  const [title, setTitle] = useState(record.title);
  const [goal, setGoal] = useState(record.goal);
  const [agenda, setAgenda] = useState<string[]>(record.agenda);
  const [item, setItem] = useState("");
  const [saved, setSaved] = useState<"idle" | "saving" | "saved">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = (next: { title?: string; goal?: string; agenda?: string[] }) => {
    if (timer.current) clearTimeout(timer.current);
    setSaved("saving");
    timer.current = setTimeout(async () => {
      const brief = { title: next.title ?? title, goal: next.goal ?? goal, agenda: next.agenda ?? agenda };
      try {
        await meetingBackend.setBrief(brief);
        if (brief.title.trim()) meetingApi.brief(brief.title.trim(), brief.agenda);
        setSaved("saved");
      } catch {
        setSaved("idle");
      }
    }, 500);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const addItem = () => {
    const t = item.trim();
    if (!t || agenda.length >= AGENDA_MAX) return;
    const next = [...agenda, t];
    setAgenda(next);
    setItem("");
    save({ agenda: next });
  };

  return (
    <>
      <div className="mt-group-head">
        <h3>Brief</h3>
        <span className="mt-quiet">{saved === "saving" ? "Saving…" : saved === "saved" ? "Saved" : "The agent reads it first"}</span>
      </div>
      <div className="mt-group">
        <label className="mt-row mt-field">
          <span className="mt-row-label">Title</span>
          <input
            value={title}
            maxLength={80}
            placeholder="Weekly sync"
            onChange={(e) => {
              setTitle(e.target.value);
              save({ title: e.target.value });
            }}
          />
        </label>
        <label className="mt-row mt-field mt-field-tall">
          <span className="mt-row-label">Goal</span>
          <textarea
            value={goal}
            rows={2}
            maxLength={600}
            placeholder="What this meeting should decide or leave with"
            onChange={(e) => {
              setGoal(e.target.value);
              save({ goal: e.target.value });
            }}
          />
        </label>
        <div className="mt-row mt-agenda">
          <span className="mt-row-label">Agenda</span>
          <div className="mt-agenda-list">
            {agenda.length > 0 && (
              <ol>
                {agenda.map((a, i) => (
                  <li key={`${i}:${a}`}>
                    <span>{a}</span>
                    <button
                      type="button"
                      className="mt-x"
                      aria-label={`Remove ${a}`}
                      tabIndex={-1}
                      onClick={() => {
                        const next = agenda.filter((_, k) => k !== i);
                        setAgenda(next);
                        save({ agenda: next });
                      }}
                    >
                      <XGlyph />
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {agenda.length < AGENDA_MAX && (
              <input
                value={item}
                maxLength={AGENDA_ITEM_MAX}
                placeholder={agenda.length ? "Add another item" : "Add an item, then Enter"}
                onChange={(e) => setItem(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addItem();
                  }
                }}
                onBlur={addItem}
              />
            )}
          </div>
        </div>
      </div>
    </>
  );
}

const KIND_WORD: Record<AttachmentKind, string> = { space: "Space", memory: "Memory", files: "On this Mac", app: "App, read only" };

function ContextGroup() {
  const rec = useMeetingRecord();
  const record = rec.record!;
  const [adding, setAdding] = useState(false);
  return (
    <>
      <div className="mt-group-head">
        <h3>Context</h3>
        <span className="mt-quiet">{record.attachments.length === 0 ? "Nothing attached" : `${record.attachments.length} attached`}</span>
      </div>
      <div className="mt-group">
        {record.attachments.map((a) => (
          <div key={a.id} className="mt-row">
            <span className="mt-kind-icon" data-kind={a.kind} aria-hidden>
              <KindGlyph kind={a.kind} />
            </span>
            <span className="mt-row-text">
              <b>{a.label}</b>
              <small>
                {KIND_WORD[a.kind]}
                {a.detail ? ` · ${a.detail}` : ""}
              </small>
            </span>
            <button type="button" className="mt-link" tabIndex={-1} onClick={() => void meetingBackend.detach(a.id).catch(() => undefined)}>
              Remove
            </button>
          </div>
        ))}
        {adding ? (
          <ContextPicker onDone={() => setAdding(false)} />
        ) : (
          <button type="button" className="mt-row mt-pick mt-add-row" tabIndex={-1} onClick={() => setAdding(true)}>
            <span className="mt-kind-icon is-add" aria-hidden>
              <PlusGlyph />
            </span>
            <span className="mt-row-text">
              <b>Add context</b>
              <small>A space, memory, a file or folder on this Mac, or an app it may read</small>
            </span>
          </button>
        )}
        <div className="mt-row mt-row-foot">
          <span className="mt-row-text">
            <small>The agent also gets the meeting chat, who is here (names only) and what each screen shows. It never gets vault items, and everything it says or shows is seen by everyone.</small>
          </span>
        </div>
      </div>
    </>
  );
}

function ContextPicker({ onDone }: { onDone(): void }) {
  const rec = useMeetingRecord();
  const [kind, setKind] = useState<AttachmentKind>("space");
  const [path, setPath] = useState("");
  const record = rec.record!;
  const options = rec.options;
  const attached = new Set(record.attachments.map((a) => `${a.kind}:${a.ref}`));
  useEffect(() => {
    void meetingBackend.loadOptions();
  }, []);
  const list: ContextOption[] = kind === "space" ? (options?.spaces ?? []) : kind === "memory" ? (options?.memory ?? []) : kind === "app" ? (options?.apps ?? []) : (options?.folders ?? []);
  const add = (k: AttachmentKind, ref: string, label?: string) => void meetingBackend.attach(k, ref, label).catch(() => undefined);
  const empty: Record<AttachmentKind, string> = {
    space: "No spaces yet. Agents make them when asked for a dashboard, a tracker or a report.",
    memory: "No memory to attach.",
    files: "No recent folders. Type a path above.",
    app: "No apps in the catalog.",
  };
  return (
    <div className="mt-picker">
      <div className="mt-picker-head">
        <div className="mt-seg mt-seg-wide" role="tablist" aria-label="Kind of context">
          {KIND_TABS.map((t) => (
            <button key={t.kind} type="button" role="tab" aria-selected={kind === t.kind} data-on={kind === t.kind || undefined} tabIndex={-1} onClick={() => setKind(t.kind)}>
              {t.label}
            </button>
          ))}
        </div>
        <button type="button" className="mt-link" tabIndex={-1} onClick={onDone}>
          Done
        </button>
      </div>
      {kind === "files" && (
        <form
          className="mt-path"
          onSubmit={(e) => {
            e.preventDefault();
            if (path.trim()) {
              add("files", path.trim());
              setPath("");
            }
          }}
        >
          <input value={path} placeholder="~/Documents/launch-plan.md or a folder" spellCheck={false} autoComplete="off" onChange={(e) => setPath(e.target.value)} />
          <button type="submit" className="pf-btn-soft mt-small-btn" disabled={!path.trim()} tabIndex={-1}>
            Attach
          </button>
        </form>
      )}
      <div className="mt-picker-list">
        {options === null && <p className="mt-picker-empty">Loading…</p>}
        {options !== null && list.length === 0 && <p className="mt-picker-empty">{empty[kind]}</p>}
        {list.map((o) => {
          const k: AttachmentKind = kind;
          const on = attached.has(`${k}:${o.ref}`);
          const busy = rec.busy === `attach:${k}:${o.ref}`;
          return (
            <button key={o.ref} type="button" className="mt-row mt-pick" tabIndex={-1} disabled={on || busy} onClick={() => add(k, o.ref, o.label)}>
              <span className="mt-kind-icon" data-kind={k} aria-hidden>
                <KindGlyph kind={k} />
              </span>
              <span className="mt-row-text">
                <b>{o.label}</b>
                <small>{k === "app" ? (o.linked ? "Connected · read only in meetings" : "Not connected") : o.detail || (k === "files" ? "Recent folder" : "")}</small>
              </span>
              <span className={on ? "mt-quiet" : "mt-go"}>{on ? "Attached" : busy ? "Attaching…" : "Attach"}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SuggestionsGroup() {
  const room = useAgentRoom();
  const { who } = useRoster();
  if (room.suggestions.length === 0) return null;
  return (
    <>
      <div className="mt-group-head">
        <h3>Suggested context</h3>
        <span className="mt-quiet">From people in the meeting</span>
      </div>
      <div className="mt-group">
        {room.suggestions.map((s) => (
          <div key={s.from} className="mt-row">
            <Face avatar={who(s.from).avatar} size="sm" />
            <span className="mt-row-text">
              <b>{s.name}</b>
              <small className="mt-wrap">{s.note}</small>
            </span>
            <button type="button" className="mt-link" tabIndex={-1} onClick={() => meetingApi.dismissSuggestion(s.from)}>
              Ignore
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

// --- A guest ---------------------------------------------------------------------------------

function GuestSections() {
  const m = useMeeting();
  const { me, who } = useRoster();
  const view = m.view!;
  const face = view.agent;
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  if (!face) return null;
  const host = who(view.hostId).name;
  const mayAsk = view.askPolicy === "everyone";
  const present = view.present.some((p) => p.id === me);
  return (
    <>
      <div className="mt-group-head">
        <h3>Agent</h3>
        <span className="mt-quiet">{host}'s agent</span>
      </div>
      <div className="mt-group">
        <div className="mt-row mt-agent-row">
          <Face avatar={face.look} size="md" />
          <span className="mt-row-text">
            <b>
              {face.name}
              <span className="mt-tag">Agent</span>
            </b>
            <small>{mayAsk ? `Ask in the meeting chat: start a line with @${face.name}.` : `Only ${host} can ask ${face.name} in this meeting.`}</small>
          </span>
        </div>
        <form
          className="mt-row mt-suggest"
          onSubmit={(e) => {
            e.preventDefault();
            if (!note.trim() || !meetingApi.suggest(note.trim())) return;
            setNote("");
            setSent(true);
            agentRoom.set({ note: null });
          }}
        >
          <span className="mt-row-text">
            <b>Suggest context</b>
            <small>{sent ? `Sent to ${host}. They decide what ${face.name} reads.` : `Only ${host} gives ${face.name} context. Say what would help.`}</small>
            <textarea value={note} rows={2} maxLength={SUGGEST_MAX} placeholder="The Q3 numbers space would help here" disabled={!present} onChange={(e) => setNote(e.target.value)} />
          </span>
          <button type="submit" className="pf-btn-soft mt-small-btn" disabled={!note.trim() || !present} tabIndex={-1}>
            Send
          </button>
        </form>
      </div>
    </>
  );
}

// --- Glyphs ----------------------------------------------------------------------------------

function SeatGlyph() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="10" cy="6.5" r="3" />
      <path d="M4.5 16.5c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8" />
    </svg>
  );
}
function PlusGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M8 3.5v9M3.5 8h9" />
    </svg>
  );
}
function XGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
    </svg>
  );
}
function KindGlyph({ kind }: { kind: AttachmentKind }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (kind === "space")
    return (
      <svg viewBox="0 0 16 16" width="15" height="15" {...p}>
        <rect x="2.5" y="2.5" width="11" height="11" rx="2.2" />
        <path d="M2.5 6h11M6 6v7.5" />
      </svg>
    );
  if (kind === "memory")
    return (
      <svg viewBox="0 0 16 16" width="15" height="15" {...p}>
        <path d="M4 2.8h6.5L12.5 5v8.2H4z" />
        <path d="M6.3 7h4M6.3 9.6h4" />
      </svg>
    );
  if (kind === "files")
    return (
      <svg viewBox="0 0 16 16" width="15" height="15" {...p}>
        <path d="M2.5 4.2c0-.7.5-1.2 1.2-1.2h2.6l1.4 1.6h4.6c.7 0 1.2.5 1.2 1.2v5.9c0 .7-.5 1.3-1.2 1.3H3.7c-.7 0-1.2-.6-1.2-1.3z" />
      </svg>
    );
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" {...p}>
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1.2" />
      <rect x="9" y="2.5" width="4.5" height="4.5" rx="1.2" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1.2" />
      <rect x="9" y="9" width="4.5" height="4.5" rx="1.2" />
    </svg>
  );
}
