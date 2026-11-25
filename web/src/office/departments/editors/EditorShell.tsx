// The Media Studio's editor for one piece (a video or a poster), opened from the studio's dashboard
// or straight from a wall screen, laid out like a media editor:
//
//   ┌ ← Media Studio / the piece's name · state · versions    Message Theo · Export · Send back · Approve ┐
//   │ assets          │ preview (the kind's own stage, dark for video)        │ comments · details      │
//   │ (files, media,  │ tools · transport                                      │                         │
//   │  versions)      │                                                        │                         │
//   └ timeline (video only, full width) ──────────────────────────────────────────────────────────────────┘
//
// New work and bigger changes are asked of the maker in chat ("Message Theo"); here the user watches,
// draws and comments on the picture, edits the timeline by hand (kept as notes for the maker), sends
// it back, approves it, or exports the files.
//
// Keys (no text box focused):
//   [ ]  versions      B (or V on a poster)  compare      A  approve      S  send back
//   R    redo, or try again      E  export      Esc  drop the note or comparison, then back to the dashboard
// The stage adds its own (Space play and pause, ← → step, V D C tools, and so on).

import { type ComponentType, useEffect, useMemo, useRef, useState } from "react";
import { useHub } from "../../hub/hubStore";
import { departmentStore, useDepartments } from "../departmentStore";
import { kindOf, notesOf } from "../departmentState";
import { deptUi } from "../deptUi";
import { messageAgent } from "../designs/studioParts";
import { MEDIA_STATE_WORD, mediaTitle } from "../interior/mediaScreen";
import { AssetsPanel } from "../media/AssetsPanel";
import { ExportMenu } from "../media/ExportMenu";
import type { Department, DepartmentKind, Item, MediaGroup, Note, NoteEdit, RenderReport } from "../types";
import { clock, STAGE_WORD, type Work } from "../work";
import { Icon, type IconName } from "./icons";
import { editLabel } from "./notes";
import { NotesPanel, type Pending } from "./NotesLayer";
import { PosterStage } from "./PosterEditor";
import { useReport, VideoStage } from "./VideoEditor";

/** What the shell can ask of the stage on screen. */
export type StageControls = {
  /** Shows a note's moment (and pauses there). */
  jump(note: Note): void;
  /** Moves to a moment (a check, an element's start). */
  seek?(t: number): void;
  /** Selects an element on the timeline (an asset picked in the panel). */
  pickElement?(id: string): void;
  /** The frame on screen as a PNG data URL, for Export (null when it cannot be read). */
  still?(): string | null;
  /** The stage's own keys; true when taken. */
  keys?(e: KeyboardEvent): boolean;
};

export type StageProps = {
  item: Item;
  /** The version to compare against, while comparing. */
  other: Item | null;
  notes: Note[];
  pending: Pending | null;
  /** Whether a click on the picture starts a note. */
  canNote: boolean;
  onPick(p: Pending): void;
  onPickNote(note: Note): void;
  register(c: StageControls | null): void;
  /** Whether comparing is possible, and the switch for it (the stage's transport shows it). */
  compare: { can: boolean; on: boolean; toggle(): void };
  /** A hand edit of the timeline, kept at once as a note for the maker (video only). */
  onEdit?(edit: NoteEdit, at: number | null, text: string): void;
  /** The element picked in the assets panel (the stage selects it on its timeline). */
  report?: RenderReport | null;
};

const STAGES: Record<MediaGroup, ComponentType<StageProps>> = { video: VideoStage, posters: PosterStage };
export const GROUP_ICON: Record<MediaGroup, IconName> = { video: "video", posters: "poster" };

const HINT: Record<MediaGroup, string> = {
  video: "Pause and use the tools under the picture: Select pins a comment to an element, Draw circles what should change, Comment pins one to a spot. Drag across the timeline's ruler to talk about a stretch, or move, trim and split clips. Everything waits here until you send it back.",
  posters: "Click on the poster to pin a comment to that spot.",
};

type Panel = "comments" | "details";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Props = {
  dept: Department;
  work: Work;
  group: MediaGroup;
  /** Back to the studio's dashboard. */
  onBack(): void;
  /** What the way back says ("Media Studio", or the team's name). */
  backWord: string;
};

export function EditorShell({ dept, work, group, onBack, backWord }: Props) {
  const { data, busy } = useDepartments();
  const kind = kindOf(data, dept);
  const [step, setStep] = useState(0);
  const [comparing, setComparing] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [sending, setSending] = useState(false);
  const [panel, setPanel] = useState<Panel>("details");
  const [focusNote, setFocusNote] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const controls = useRef<StageControls | null>(null);

  // A new version arrived: show the newest, drop what was in progress.
  const newestId = work.newest.id;
  useEffect(() => {
    setStep(0);
    setPending(null);
    setSending(false);
    setComparing(false);
  }, [newestId]);

  const shownIndex = Math.min(step, work.versions.length - 1);
  const item = work.versions[shownIndex];
  const before = work.versions[shownIndex + 1] ?? null;
  const other = comparing ? before : null;
  const notes = notesOf(data, item.id);
  const openNotes = notes.filter((n) => n.state === "open" && !n.versionId);
  const isNewest = shownIndex === 0;
  const canNote = isNewest && (item.state === "review" || item.state === "approved");
  const ready = item.state !== "making" && !(item.state === "failed" && !item.file);
  const newestItem = work.versions[0];
  const canReopen = newestItem.state === "review" || newestItem.state === "approved";
  const report = useReport(ready ? item : null);
  const labels = useLabels(report);
  const labelOf = (id: string) => labels.get(id) ?? id;
  const maker = useMaker(dept, kind, item);
  const title = mediaTitle(item.brief);

  // Comments first when there are any (or the piece takes them); details otherwise.
  const startedOn = useRef<string | null>(null);
  useEffect(() => {
    if (startedOn.current === work.group) return;
    startedOn.current = work.group;
    setPanel(notes.length || canNote ? "comments" : "details");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work.group]);

  const act = {
    approve: () => isNewest && item.state === "review" && void departmentStore.approve(item.id),
    redo: () => {
      if (!isNewest) return;
      if (item.state === "failed") void departmentStore.retryItem(item.id);
      else if (item.state === "review" || item.state === "approved") void departmentStore.redo(item.id);
    },
    sendBack: () => {
      if (!canNote) return;
      setSending(true);
      setPanel("comments");
    },
    another: () => void departmentStore.newJob(dept.id, item.brief, 1, { workKind: item.kind === "image" ? "poster" : item.kind, format: work.job?.format ?? undefined }),
  };

  const keys = useRef<(e: KeyboardEvent, editable: boolean) => boolean>(() => false);
  keys.current = (e, editable) => {
    if (editable) {
      // Esc in a text box drops what is being written (the note, the send back) or leaves the box.
      if (e.code !== "Escape") return false;
      if (pending) setPending(null);
      else if (sending) setSending(false);
      else (e.target as HTMLElement | null)?.blur?.();
      return true;
    }
    if (e.code === "Escape") {
      // One thing at a time; with nothing open, back to the dashboard.
      if (exporting) setExporting(false);
      else if (pending) setPending(null);
      else if (sending) setSending(false);
      else if (comparing) setComparing(false);
      else onBack();
      return true;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    if (controls.current?.keys?.(e)) return true;
    if (e.repeat) return e.code.startsWith("Key") || e.code.startsWith("Bracket");
    switch (e.code) {
      case "BracketLeft":
        setStep(Math.min(work.versions.length - 1, shownIndex + 1));
        return true;
      case "BracketRight":
        setStep(Math.max(0, shownIndex - 1));
        return true;
      case "KeyB":
      case "KeyV":
        if (before) setComparing(!comparing);
        return true;
      case "KeyA":
        act.approve();
        return true;
      case "KeyS":
        act.sendBack();
        return true;
      case "KeyR":
        act.redo();
        return true;
      case "KeyE":
        if (ready && item.file) setExporting((x) => !x);
        return true;
      default:
        return false;
    }
  };
  useEffect(() => {
    deptUi.setViewKeys((e, editable) => keys.current(e, editable));
    return () => deptUi.setViewKeys(null);
  }, []);

  if (!kind) return <p className="dpt-empty">This building's kind is not known to this version of Polly.</p>;
  const Stage = STAGES[group];
  const progress = data.progress[item.id];
  const hasTimeline = group === "video" && ready;
  const askable = !!item.madeBy && !!maker.agent;

  return (
    <div className="mse" data-group={group} data-timeline={hasTimeline || undefined}>
      <header className="mse-top">
        <button type="button" className="mse-back" tabIndex={-1} onClick={onBack} title="Back to the studio (Esc)">
          <Icon name="back" size={16} />
          {backWord}
        </button>
        <span className="mse-crumb" aria-hidden>
          /
        </span>
        <div className="mse-title">
          <h2 title={item.brief}>{title}</h2>
          <span className="mse-state" data-state={item.state}>
            {item.state === "making" && progress ? `${STAGE_WORD[progress.stage]} · ${Math.round(progress.done * 100)}%` : MEDIA_STATE_WORD[item.state]}
          </span>
        </div>
        {work.versions.length > 1 && (
          <span className="mse-seg" role="group" aria-label="Versions">
            {[...work.versions].reverse().map((v) => {
              const i = work.versions.indexOf(v);
              return (
                <button key={v.id} type="button" tabIndex={-1} aria-pressed={i === shownIndex} title={`Version ${v.version}${i === 0 ? ", the newest" : ""} ([ ])`} onClick={() => setStep(i)}>
                  v{v.version}
                </button>
              );
            })}
          </span>
        )}
        <span className="mse-gap" />
        {askable && (
          <button type="button" className="mse-btn is-quiet" tabIndex={-1} onClick={() => messageAgent(item.madeBy)} title={`Ask ${maker.name} for a change or something new, in chat`}>
            <Icon name="chat" />
            Message {maker.name}
          </button>
        )}
        {ready && item.file && <ExportMenu item={item} group={group} open={exporting} onOpen={setExporting} still={() => controls.current?.still?.() ?? null} />}
        {isNewest && item.state === "failed" ? (
          <button type="button" className="mse-btn is-ink" tabIndex={-1} disabled={!!busy[item.id]} onClick={act.redo}>
            <Icon name="restart" /> Try again
          </button>
        ) : (
          <>
            <button type="button" className="mse-btn" tabIndex={-1} disabled={!canNote || !!busy[item.id]} onClick={act.sendBack} title="Send back with your comments (S)">
              <Icon name="sendBack" />
              Send back{openNotes.length ? <span className="mse-n">{openNotes.length}</span> : null}
            </button>
            <button type="button" className="mse-btn is-ink" tabIndex={-1} disabled={!isNewest || item.state !== "review" || !!busy[item.id]} onClick={act.approve} title="Approve (A)">
              <Icon name="check" />
              {item.state === "approved" && isNewest ? "Approved" : "Approve"}
            </button>
          </>
        )}
      </header>

      <AssetsPanel
        dept={dept}
        work={work}
        item={item}
        group={group}
        report={report}
        shownIndex={shownIndex}
        onVersion={setStep}
        onPickElement={(id, at) => {
          controls.current?.pickElement?.(id);
          if (at !== null) controls.current?.seek?.(at);
        }}
      />

      {ready ? (
        <Stage
          key={item.id}
          item={item}
          other={other}
          notes={notes}
          pending={pending}
          canNote={canNote}
          report={report}
          onPick={(p) => {
            setSending(false);
            setPending(p);
            setPanel("comments");
          }}
          onPickNote={(n) => {
            setFocusNote(n.id);
            setPanel("comments");
          }}
          register={(c) => (controls.current = c)}
          compare={{ can: !!before, on: comparing, toggle: () => setComparing(!comparing) }}
          onEdit={async (edit, at, text) => {
            setPending(null);
            const made = await departmentStore.addNote(item.id, { text, at, x: 0.5, y: 0.5, edit });
            if (made) {
              setFocusNote(made.id);
              setPanel("comments");
            }
          }}
        />
      ) : (
        <section className="mse-stage mse-card" data-dark={group === "video" || undefined}>
          {item.state === "making" ? (
            <Making item={item} group={group} done={progress?.done ?? null} stage={progress ? STAGE_WORD[progress.stage] : group === "video" ? "Writing the scenes" : "Laying it out"} who={maker.name} busy={!!busy[item.id]} />
          ) : (
            <Failed item={item} busy={!!busy[item.id]} canRetry={isNewest} />
          )}
        </section>
      )}

      <aside className="mse-side mse-card" aria-label="Comments and details">
        <nav className="mse-tabs" role="tablist">
          {(["comments", "details"] as Panel[]).map((p) => (
            <button key={p} type="button" role="tab" tabIndex={-1} aria-selected={panel === p} onClick={() => setPanel(p)}>
              <Icon name={p === "comments" ? "note" : "layers"} size={15} />
              {p === "comments" ? "Comments" : "Details"}
              {p === "comments" && notes.length > 0 && <span className="mse-n" data-quiet={!openNotes.length || undefined}>{openNotes.length || notes.length}</span>}
            </button>
          ))}
        </nav>
        <div className="mse-side-body">
          {panel === "comments" ? (
            sending ? (
              <SendBack item={item} notes={openNotes.length} maker={maker.name} busy={!!busy[item.id]} onDone={() => setSending(false)} />
            ) : (
              <NotesPanel
                notes={notes}
                pending={pending}
                blocked={!isNewest ? "This is an older version. Comments go on the newest one." : item.state === "making" ? "Comments open once it is ready." : ""}
                hint={HINT[group]}
                busy={!!busy[`${item.id}:note`]}
                focusNote={focusNote}
                onCancel={() => setPending(null)}
                onJump={(n) => {
                  setFocusNote(n.id);
                  controls.current?.jump(n);
                }}
                label={(id) => labelOf(id)}
                canEdit={canNote}
                canReopen={canReopen}
                noteBusy={(n) => !!busy[`${n.id}:note`]}
                onChange={(n, text) => departmentStore.changeNote(item.id, n.id, text)}
                onRemove={(n) => void departmentStore.removeNote(item.id, n.id)}
                onReopen={async (n) => {
                  const made = await departmentStore.reopenNote(item.id, n.id);
                  if (made) {
                    setStep(0);
                    setFocusNote(made.id);
                  }
                }}
                onSend={act.sendBack}
                onAdd={async (text) => {
                  if (!pending) return false;
                  const words = text || (pending.edit ? editLabel(pending.edit, pending.at, labelOf(pending.edit.element)) : "");
                  if (!words) return false;
                  const made = await departmentStore.addNote(item.id, {
                    text: words,
                    at: pending.at,
                    to: pending.to ?? null,
                    x: pending.x,
                    y: pending.y,
                    still: pending.still,
                    element: pending.element?.id ?? null,
                    marks: pending.marks,
                    edit: pending.edit ?? null,
                  });
                  if (made) {
                    setPending(null);
                    setFocusNote(made.id);
                  }
                  return !!made;
                }}
              />
            )
          ) : (
            <Details
              item={item}
              work={work}
              maker={maker.name}
              report={report}
              canNote={canNote}
              busy={!!busy[item.id] || !!busy.job}
              act={act}
              onSeek={(t) => controls.current?.seek?.(t)}
            />
          )}
        </div>
      </aside>
    </div>
  );
}

/** The render report's element names by id, for the comments list ("Title" for #title). */
function useLabels(report: RenderReport | null): Map<string, string> {
  return useMemo(() => {
    const out = new Map<string, string>();
    report?.scenes.forEach((s) => s.elements.forEach((e) => out.set(e.id, e.label || e.id)));
    report?.elements?.forEach((e) => out.set(e.id, e.label || e.id));
    return out;
  }, [report]);
}

/** Who made the piece: their name ("Theo", "the studio") and whether they are in the office. */
function useMaker(dept: Department, kind: DepartmentKind | undefined, item: Item): { name: string; agent: boolean } {
  const { data } = useHub();
  const index = dept.residentIds.indexOf(item.madeBy);
  const agent = data.agents.find((a) => a.id === item.madeBy);
  const resident = index >= 0 ? kind?.residents[index] : undefined;
  return { name: agent?.name ?? resident?.name ?? "the maker", agent: !!agent };
}

function Making({ item, group, done, stage, who, busy }: { item: Item; group: MediaGroup; done: number | null; stage: string; who: string; busy: boolean }) {
  const pct = done === null ? null : Math.round(done * 100);
  return (
    <div className="mse-making" role="status">
      <span className="mse-making-icon" aria-hidden>
        <Icon name={GROUP_ICON[group]} size={24} />
      </span>
      <p className="mse-making-word">{stage}</p>
      <div className="mse-bar" aria-hidden>
        <span style={done === null ? undefined : { transform: `scaleX(${Math.max(0.04, done)})` }} data-moving={done === null || undefined} />
      </div>
      <p className="mse-quiet">{pct === null ? `${who[0]?.toUpperCase()}${who.slice(1)} is making it. It shows here as soon as it is rendered.` : `${pct}% done`}</p>
      <button type="button" className="mse-btn" tabIndex={-1} disabled={busy} onClick={() => void departmentStore.cancel(item.id)}>
        <Icon name="close" /> Stop
      </button>
    </div>
  );
}

function Failed({ item, busy, canRetry }: { item: Item; busy: boolean; canRetry: boolean }) {
  return (
    <div className="mse-making" role="alert">
      <p className="mse-making-word">This could not be made</p>
      <p className="mse-failed">{item.reason || "No reason was given."}</p>
      {canRetry && (
        <button type="button" className="mse-btn is-ink" tabIndex={-1} disabled={busy} onClick={() => void departmentStore.retryItem(item.id)}>
          <Icon name="restart" /> Try again
        </button>
      )}
    </div>
  );
}

const ratio = (w: number, h: number): string => {
  if (!w || !h) return "";
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  const d = g(w, h);
  return `${w / d}:${h / d}`;
};

const SEVERITY_WORD = { error: "Blocks", warning: "Check", info: "Note" } as const;

function Details(props: { item: Item; work: Work; maker: string; report: RenderReport | null; canNote: boolean; busy: boolean; act: { redo(): void; another(): void }; onSeek(t: number): void }) {
  const { item, work, report } = props;
  const format = work.job?.format;
  const width = report?.width || format?.width || 0;
  const height = report?.height || format?.height || 0;
  const seconds = report?.duration || format?.seconds || 0;
  const checks = report?.checks ?? [];
  return (
    <div className="mse-details">
      <section className="mse-field">
        <h5>Brief</h5>
        <p className="mse-well">{item.brief}</p>
      </section>
      <dl className="mse-facts">
        <div>
          <dt>Made by</dt>
          <dd>{props.maker[0]?.toUpperCase() + props.maker.slice(1)}</dd>
        </div>
        <div>
          <dt>Version</dt>
          <dd>
            v{item.version}
            <span className="mse-quiet"> of {work.versions.length}</span>
          </dd>
        </div>
        {width > 0 && (
          <div>
            <dt>Size</dt>
            <dd>
              {width} × {height} <span className="mse-quiet">{ratio(width, height)}</span>
            </dd>
          </div>
        )}
        {seconds > 0 && (
          <div>
            <dt>Length</dt>
            <dd>
              {clock(seconds)}
              {report?.fps ? <span className="mse-quiet"> · {report.fps} fps</span> : null}
            </dd>
          </div>
        )}
        {report && (
          <div>
            <dt>Scenes</dt>
            <dd>{report.scenes.length}</dd>
          </div>
        )}
        {work.job?.from.kind === "team" && (
          <div>
            <dt>For</dt>
            <dd>{work.job.from.name || "a team"}</dd>
          </div>
        )}
      </dl>
      {item.comment && (
        <section className="mse-field">
          <h5>You said</h5>
          <p className="mse-value">“{item.comment}”</p>
        </section>
      )}
      {checks.length > 0 && (
        <section className="mse-field">
          <h5>The engine's checks</h5>
          <ul className="mse-checks">
            {checks.map((c, i) => (
              <li key={i}>
                <button type="button" tabIndex={-1} data-severity={c.severity} disabled={c.at == null} onClick={() => c.at != null && props.onSeek(c.at)}>
                  <span className="mse-check-tag">{SEVERITY_WORD[c.severity]}</span>
                  <span className="mse-check-text">
                    {c.why}
                    {c.hint ? <em> {c.hint}</em> : null}
                  </span>
                  {c.at != null && <span className="mse-check-at">{clock(c.at, true)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {item.state === "failed" && item.file && <p className="mse-failed">{item.reason}</p>}
      <div className="mse-foot">
        <button type="button" className="mse-btn" tabIndex={-1} disabled={!props.canNote || props.busy} onClick={props.act.redo} title="Make it again from the same brief (R)">
          <Icon name="restart" /> Redo
        </button>
        <button type="button" className="mse-btn" tabIndex={-1} disabled={props.busy} onClick={props.act.another} title="A new piece from the same brief">
          <Icon name="plus" /> Another like this
        </button>
      </div>
    </div>
  );
}

function SendBack({ item, notes, maker, busy, onDone }: { item: Item; notes: number; maker: string; busy: boolean; onDone(): void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const ok = notes > 0 || !!text.trim();
  const send = async () => {
    if (!ok || busy) return;
    if (await departmentStore.comment(item.id, text.trim())) onDone();
  };
  return (
    <form
      className="mse-details"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <section className="mse-field">
        <h5>Send back to {maker}</h5>
        <p className="mse-quiet">{notes ? `${plural(notes, "comment goes", "comments go")} back with a still of each moment. ${maker[0]?.toUpperCase()}${maker.slice(1)} makes a new version next to this one.` : `Say what should change. ${maker[0]?.toUpperCase()}${maker.slice(1)} makes a new version next to this one.`}</p>
      </section>
      <textarea
        ref={box}
        className="mse-input"
        rows={4}
        value={text}
        maxLength={2000}
        placeholder={notes ? "Anything else? (optional)" : "What should change?"}
        aria-label="Your comment"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <div className="mse-foot is-end">
        <button type="button" className="mse-btn" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="mse-btn is-ink" disabled={!ok || busy}>
          <Icon name="sendBack" /> Send back
        </button>
      </div>
    </form>
  );
}
