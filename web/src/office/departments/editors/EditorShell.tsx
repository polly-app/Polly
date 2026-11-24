// One editor's frame, the same for Video, Posters, Audio and Games, laid out like a media editor:
//
//   ┌ top bar: the piece's name, versions, Send back, Approve ─────────────────────────┐
//   │ library         │ preview (the kind's own stage)              │ inspector         │
//   │ (new + pieces)  │ transport                                    │ Review·Notes·New  │
//   └ timeline (video only, full width) ───────────────────────────────────────────────┘
//
// The stage renders the preview card (and, for video, the timeline card) straight into this grid.
//
// Keys (no text box focused):
//   ↑ ↓  choose a piece      [ ]  versions      B (or V, where the stage leaves it)  compare
//   A    approve             S  send back (with the notes)       R  redo, or try again
//   N    new job             Esc  drop the note being written, then the comparison
// The stage adds its own (Space play and pause, ← → step, and so on).

import { type ComponentType, useEffect, useMemo, useRef, useState } from "react";
import { useHub } from "../../hub/hubStore";
import { STATE_WORD } from "../canvasLayout";
import { departmentStore, useDepartments } from "../departmentStore";
import { kindOf, notesOf } from "../departmentState";
import { deptUi } from "../deptUi";
import { ItemPicture } from "../ItemPicture";
import type { Department, DepartmentKind, Format, Item, Note, NoteEdit, MediaGroup } from "../types";
import { clock, GROUP_KIND, GROUP_WORD, STAGE_WORD, type Work, worksOf } from "../work";
import { AudioStage } from "./AudioEditor";
import { GameStage } from "./GameEditor";
import { Icon, type IconName } from "./icons";
import { editLabel } from "./notes";
import { NotesPanel, type Pending } from "./NotesLayer";
import { PosterStage } from "./PosterEditor";
import { useReport, VideoStage } from "./VideoEditor";

/** What the shell can ask of the stage on screen. */
export type StageControls = {
  /** Shows a note's moment (and pauses there). */
  jump(note: Note): void;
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
};

const STAGES: Record<MediaGroup, ComponentType<StageProps>> = { video: VideoStage, posters: PosterStage, audio: AudioStage, games: GameStage };
export const GROUP_ICON: Record<MediaGroup, IconName> = { video: "video", posters: "poster", audio: "audio", games: "game" };

const HINT: Record<MediaGroup, string> = {
  video: "Select an element, draw over the picture or comment on a spot. Drag on the timeline's ruler to talk about a stretch, or move, trim and split clips: everything waits here until you send it back.",
  posters: "Click on the poster to leave a note on that spot.",
  audio: "Click on the waveform to leave a note at that moment.",
  games: "Press Note while playing: the game pauses and you click on what felt wrong.",
};

type Panel = "review" | "notes" | "new";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function EditorShell({ dept, group, teamId = null }: { dept: Department; group: MediaGroup; teamId?: string | null }) {
  const { data, busy } = useDepartments();
  const kind = kindOf(data, dept);
  const works = useMemo(() => worksOf(data, dept.id, group, teamId), [data, dept.id, group, teamId]);
  const [pick, setPick] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [comparing, setComparing] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [sending, setSending] = useState(false);
  const [panel, setPanel] = useState<Panel>("review");
  const [focusNote, setFocusNote] = useState<string | null>(null);
  const controls = useRef<StageControls | null>(null);
  const briefRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const work = works.find((w) => w.group === pick) ?? works[0] ?? null;
  useEffect(() => {
    if (work && work.group !== pick) setPick(work.group);
  }, [work, pick]);
  // Nothing to review yet: the inspector starts on a new job.
  useEffect(() => {
    if (!works.length) setPanel("new");
  }, [works.length]);
  // A new version arrived or another piece was chosen: show the newest, drop what was in progress.
  const newestId = work?.newest.id;
  useEffect(() => {
    setStep(0);
    setPending(null);
    setSending(false);
    setComparing(false);
  }, [newestId]);

  const shownIndex = work ? Math.min(step, work.versions.length - 1) : 0;
  const item = work?.versions[shownIndex] ?? null;
  const before = work ? (work.versions[shownIndex + 1] ?? null) : null;
  const other = comparing ? before : null;
  const notes = item ? notesOf(data, item.id) : [];
  const openNotes = notes.filter((n) => n.state === "open" && !n.versionId);
  const isNewest = shownIndex === 0;
  const canNote = !!item && isNewest && (item.state === "review" || item.state === "approved");
  const ready = !!item && item.state !== "making" && !(item.state === "failed" && !item.file);
  // Reopening puts a note on the newest version, so that one must take notes.
  const newestItem = work?.versions[0] ?? null;
  const canReopen = !!newestItem && (newestItem.state === "review" || newestItem.state === "approved");
  const labels = useLabels(item);
  const labelOf = (id: string) => labels.get(id) ?? id;

  const act = {
    approve: () => item && isNewest && item.state === "review" && void departmentStore.approve(item.id),
    redo: () => {
      if (!item || !isNewest) return;
      if (item.state === "failed") void departmentStore.retryItem(item.id);
      else if (item.state === "review" || item.state === "approved") void departmentStore.redo(item.id);
    },
    sendBack: () => {
      if (!canNote) return;
      setSending(true);
      setPanel("review");
    },
    another: () => {
      if (!item || !work) return;
      void departmentStore.newJob(dept.id, item.brief, 1, { workKind: item.kind === "image" ? "poster" : item.kind, format: work.job?.format ?? undefined });
    },
    newJob: () => {
      setPanel("new");
      setTimeout(() => briefRef.current?.focus(), 0);
    },
  };

  const keys = useRef<(e: KeyboardEvent, editable: boolean) => boolean>(() => false);
  keys.current = (e, editable) => {
    if (editable) {
      // Esc in a text box drops what is being written (the note, the send back) or leaves the box;
      // it never closes the whole view from inside a box.
      if (e.code !== "Escape") return false;
      if (pending) setPending(null);
      else if (sending) setSending(false);
      else (e.target as HTMLElement | null)?.blur?.();
      return true;
    }
    if (e.code === "Escape") {
      // One thing at a time; with nothing open, Esc leaves (the host closes the view).
      if (pending) setPending(null);
      else if (sending) setSending(false);
      else if (comparing) setComparing(false);
      else return false;
      return true;
    }
    if (controls.current?.keys?.(e)) return true;
    const at = work ? works.indexOf(work) : -1;
    const move = (to: number) => {
      const next = works[Math.max(0, Math.min(works.length - 1, to))];
      if (next) {
        setPick(next.group);
        listRef.current?.querySelector(`[data-group="${CSS.escape(next.group)}"]`)?.scrollIntoView({ block: "nearest" });
      }
      return true;
    };
    if (e.repeat && e.code !== "ArrowUp" && e.code !== "ArrowDown") return e.code.startsWith("Key") || e.code.startsWith("Bracket");
    switch (e.code) {
      case "ArrowUp":
        return move(at - 1);
      case "ArrowDown":
        return move(at + 1);
      case "BracketLeft":
        if (work) setStep(Math.min(work.versions.length - 1, shownIndex + 1));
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
      case "KeyN":
        act.newJob();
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
  const progress = item ? data.progress[item.id] : undefined;
  const words = GROUP_WORD[group];
  const hasTimeline = group === "video" && ready;

  return (
    <div className="med-shell" data-group={group} data-timeline={hasTimeline || undefined}>
      <header className="med-top">
        <span className="med-top-icon" aria-hidden>
          <Icon name={GROUP_ICON[group]} size={18} />
        </span>
        <div className="med-top-title">
          <h3 title={item?.brief}>{item ? item.brief : `No ${words.many} yet`}</h3>
          {item && <TopMeta dept={dept} kind={kind} item={item} work={work!} />}
        </div>
        {work && work.versions.length > 1 && (
          <span className="med-seg" role="group" aria-label="Versions">
            {[...work.versions].reverse().map((v) => {
              const i = work.versions.indexOf(v);
              return (
                <button key={v.id} type="button" tabIndex={-1} aria-pressed={i === shownIndex} onClick={() => setStep(i)}>
                  v{v.version}
                </button>
              );
            })}
          </span>
        )}
        {item && (
          <div className="med-top-actions">
            {isNewest && item.state === "failed" ? (
              <button type="button" className="med-btn is-dark" tabIndex={-1} disabled={!!busy[item.id]} onClick={act.redo}>
                <Icon name="restart" /> Try again
              </button>
            ) : (
              <>
                <button type="button" className="med-btn" tabIndex={-1} disabled={!canNote || !!busy[item.id]} onClick={act.sendBack} title="Send back (S)">
                  <Icon name="sendBack" />
                  {openNotes.length ? `Send back · ${openNotes.length}` : "Send back"}
                </button>
                <button type="button" className="med-btn is-dark" tabIndex={-1} disabled={!isNewest || item.state !== "review" || !!busy[item.id]} onClick={act.approve} title="Approve (A)">
                  <Icon name="check" />
                  {item.state === "approved" && isNewest ? "Approved" : "Approve"}
                </button>
              </>
            )}
          </div>
        )}
      </header>

      <aside className="med-card med-lib" aria-label={`${words.title}: all work`}>
        <header className="med-card-head">
          <h4>{words.title}</h4>
          <span className="med-quiet">{works.length}</span>
        </header>
        <div className="med-lib-grid" ref={listRef} role="listbox" aria-label={words.title}>
          <button type="button" tabIndex={-1} className="med-lib-new" data-active={panel === "new" || undefined} onClick={act.newJob}>
            <Icon name="plus" size={18} />
            <span>New {words.one}</span>
          </button>
          {works.map((w) => (
            <LibTile key={w.group} work={w} active={w === work} progress={data.progress[w.newest.id]?.done} onPick={() => setPick(w.group)} />
          ))}
        </div>
      </aside>

      {item && work && ready ? (
        <Stage
          key={item.id}
          item={item}
          other={other}
          notes={notes}
          pending={pending}
          canNote={canNote}
          onPick={(p) => {
            setSending(false);
            setPending(p);
            setPanel("notes");
          }}
          onPickNote={(n) => {
            setFocusNote(n.id);
            setPanel("notes");
          }}
          register={(c) => (controls.current = c)}
          compare={{ can: !!before, on: comparing, toggle: () => setComparing(!comparing) }}
          onEdit={async (edit, at, text) => {
            setPending(null);
            const made = await departmentStore.addNote(item.id, { text, at, x: 0.5, y: 0.5, edit });
            if (made) {
              setFocusNote(made.id);
              setPanel("notes");
            }
          }}
        />
      ) : (
        <section className="med-card med-preview">
          {item?.state === "making" ? (
            <Making item={item} done={progress?.done ?? null} stage={progress ? STAGE_WORD[progress.stage] : "Writing it"} busy={!!busy[item.id]} />
          ) : item ? (
            <Failed item={item} busy={!!busy[item.id]} canRetry={isNewest} />
          ) : (
            <div className="med-making">
              <span className="med-empty-icon" aria-hidden>
                <Icon name={GROUP_ICON[group]} size={26} />
              </span>
              <p className="med-making-word">No {words.many} yet</p>
              <p className="med-quiet">Describe one on the right and the studio makes it.</p>
            </div>
          )}
        </section>
      )}

      <aside className="med-card med-side" aria-label="Inspector">
        <nav className="med-side-tabs" role="tablist">
          {(["review", "notes", "new"] as Panel[]).map((p) => (
            <button key={p} type="button" role="tab" tabIndex={-1} aria-selected={panel === p} onClick={() => (p === "new" ? act.newJob() : setPanel(p))}>
              {p === "review" ? "Review" : p === "notes" ? "Notes" : `New ${words.one}`}
              {p === "notes" && openNotes.length > 0 && <span className="med-count">{openNotes.length}</span>}
            </button>
          ))}
        </nav>
        <div className="med-side-body">
          {panel === "new" ? (
            <NewJob dept={dept} kind={kind} group={group} briefRef={briefRef} onStarted={() => setPanel("review")} />
          ) : !item || !work ? (
            <p className="med-quiet">Nothing to review yet.</p>
          ) : panel === "notes" ? (
            <NotesPanel
              notes={notes}
              pending={pending}
              blocked={!isNewest ? "This is an older version. Notes go on the newest one." : item.state === "making" ? "Notes open once it is ready." : ""}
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
          ) : sending ? (
            <SendBack item={item} notes={openNotes.length} busy={!!busy[item.id]} onDone={() => setSending(false)} />
          ) : (
            <Review dept={dept} kind={kind} item={item} work={work} isNewest={isNewest} canNote={canNote} busy={!!busy[item.id] || !!busy.job} act={act} />
          )}
        </div>
      </aside>
    </div>
  );
}

/** The render report's element names by id, for the notes list ("Title" for #title). */
function useLabels(item: Item | null): Map<string, string> {
  const report = useReport(item);
  const out = new Map<string, string>();
  report?.scenes.forEach((s) => s.elements.forEach((e) => out.set(e.id, e.label || e.id)));
  report?.elements?.forEach((e) => out.set(e.id, e.label || e.id));
  return out;
}

/** "v3 · Ready for review · Theo, motion designer". */
function TopMeta({ dept, kind, item, work }: { dept: Department; kind: DepartmentKind; item: Item; work: Work }) {
  const maker = useMaker(dept, kind, item);
  return (
    <p className="med-top-meta">
      <span className="med-badge" data-state={item.state}>
        {STATE_WORD[item.state]}
      </span>
      v{item.version} · {maker}
      {work.job?.from.kind === "team" ? ` · for ${work.job.from.name || "a team"}` : ""}
    </p>
  );
}

function useMaker(dept: Department, kind: DepartmentKind, item: Item): string {
  const { data } = useHub();
  const index = dept.residentIds.indexOf(item.madeBy);
  const agent = data.agents.find((a) => a.id === item.madeBy);
  const resident = index >= 0 ? kind.residents[index] : undefined;
  const name = agent?.name ?? resident?.name ?? "";
  return name ? `${name}${resident ? `, ${resident.title.toLowerCase()}` : ""}` : "The studio";
}

const SHORT_STATE: Record<Item["state"], string> = { making: "Making", review: "Review", approved: "Approved", commented: "Sent back", redo: "Redo", failed: "Failed" };

function LibTile({ work, active, progress, onPick }: { work: Work; active: boolean; progress: number | undefined; onPick(): void }) {
  const item = work.newest;
  const seconds = work.job?.format?.seconds;
  return (
    <button type="button" tabIndex={-1} role="option" aria-selected={active} className="med-tile" data-group={work.group} data-active={active || undefined} onClick={onPick}>
      <span className="med-tile-pic">
        <ItemPicture item={item} size="md" />
        {item.state !== "approved" && (
          <span className="med-tile-state" data-state={item.state}>
            {item.state === "making" && progress !== undefined ? `${Math.round(progress * 100)}%` : SHORT_STATE[item.state]}
          </span>
        )}
        {seconds ? <span className="med-tile-time">{clock(seconds)}</span> : null}
      </span>
      <span className="med-tile-name">{item.brief}</span>
      <span className="med-tile-meta">
        v{item.version}
        {work.job?.from.kind === "team" ? ` · ${work.job.from.name || "a team"}` : ""}
      </span>
    </button>
  );
}

function Making({ item, done, stage, busy }: { item: Item; done: number | null; stage: string; busy: boolean }) {
  const pct = done === null ? null : Math.round(done * 100);
  return (
    <div className="med-making" role="status">
      <p className="med-making-word">{stage}</p>
      <div className="med-bar" aria-hidden>
        <span style={{ transform: `scaleX(${done ?? 0.04})` }} />
      </div>
      <p className="med-quiet">{pct === null ? "The maker is writing it. It shows here as soon as it is rendered." : `${pct}% done`}</p>
      <button type="button" className="med-btn" tabIndex={-1} disabled={busy} onClick={() => void departmentStore.cancel(item.id)}>
        <Icon name="close" /> Stop
      </button>
    </div>
  );
}

function Failed({ item, busy, canRetry }: { item: Item; busy: boolean; canRetry: boolean }) {
  return (
    <div className="med-making" role="alert">
      <p className="med-making-word">This could not be made</p>
      <p className="med-failed-reason">{item.reason || "No reason was given."}</p>
      {canRetry && (
        <button type="button" className="med-btn is-dark" tabIndex={-1} disabled={busy} onClick={() => void departmentStore.retryItem(item.id)}>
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

function Review(props: { dept: Department; kind: DepartmentKind; item: Item; work: Work; isNewest: boolean; canNote: boolean; busy: boolean; act: { redo(): void; another(): void } }) {
  const { item, work } = props;
  const maker = useMaker(props.dept, props.kind, item);
  const format = work.job?.format;
  return (
    <div className="med-review">
      <section className="med-field">
        <h5>Brief</h5>
        <p className="med-well">{item.brief}</p>
      </section>
      <section className="med-field">
        <h5>Made by</h5>
        <p className="med-value">{maker}</p>
      </section>
      {format && format.width > 0 && (
        <section className="med-field med-field-row">
          <div>
            <h5>Size</h5>
            <p className="med-value">
              {format.width} × {format.height} <span className="med-quiet">{ratio(format.width, format.height)}</span>
            </p>
          </div>
          {format.seconds ? (
            <div>
              <h5>Length</h5>
              <p className="med-value">{clock(format.seconds)}</p>
            </div>
          ) : null}
        </section>
      )}
      {item.comment && (
        <section className="med-field">
          <h5>You said</h5>
          <p className="med-value">“{item.comment}”</p>
        </section>
      )}
      {item.help && (
        <section className="med-field">
          <h5>Controls</h5>
          <p className="med-value">{item.help}</p>
        </section>
      )}
      {item.state === "failed" && item.file && <p className="med-failed-reason">{item.reason}</p>}
      <div className="med-review-foot">
        <button type="button" className="med-btn" tabIndex={-1} disabled={!props.canNote || props.busy} onClick={props.act.redo} title="Redo (R)">
          <Icon name="restart" /> Redo
        </button>
        <button type="button" className="med-btn" tabIndex={-1} disabled={props.busy} onClick={props.act.another}>
          <Icon name="plus" /> Another like this
        </button>
      </div>
    </div>
  );
}

function SendBack({ item, notes, busy, onDone }: { item: Item; notes: number; busy: boolean; onDone(): void }) {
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
      className="med-review"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <section className="med-field">
        <h5>Send back</h5>
        <p className="med-quiet">{notes ? `${plural(notes, "note goes", "notes go")} back to the maker with a still of each moment.` : "Say what should change. The maker makes a new version next to this one."}</p>
      </section>
      <textarea
        ref={box}
        className="med-input"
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
      <div className="med-review-foot">
        <button type="button" className="med-btn" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="med-btn is-dark" disabled={!ok || busy}>
          <Icon name="sendBack" /> Send back
        </button>
      </div>
    </form>
  );
}

const LENGTHS: Record<MediaGroup, number[]> = { video: [6, 15, 30, 60], audio: [6, 15, 30], posters: [], games: [] };

function NewJob(props: { dept: Department; kind: DepartmentKind; group: MediaGroup; briefRef: React.RefObject<HTMLTextAreaElement | null>; onStarted(): void }) {
  const { dept, kind, group, briefRef } = props;
  const { data, busy } = useDepartments();
  const [brief, setBrief] = useState("");
  const [count, setCount] = useState(1);
  const formats = group === "audio" ? [] : (kind.formats ?? []);
  const [formatId, setFormatId] = useState<string>(group === "posters" ? "story" : "landscape");
  const maxSeconds = dept.settings.maxSeconds ?? 60;
  const lengths = LENGTHS[group].filter((s) => s <= maxSeconds);
  const [seconds, setSeconds] = useState(lengths[1] ?? lengths[0] ?? 0);
  const words = GROUP_WORD[group];
  // Pictures keep working without the engine; everything that renders needs it.
  const blocked =
    group === "posters"
      ? !data.engine.ready && !data.images.ready
        ? data.engine.message || data.images.message || "Posters are not set up."
        : ""
      : !data.engine.ready
        ? data.engine.message || "The media engine is not on this Mac yet."
        : "";
  const send = async () => {
    if (!brief.trim() || blocked) return;
    const preset = formats.find((f) => f.id === formatId) ?? formats[0];
    const format: Format | undefined = preset || lengths.length ? { width: preset?.width ?? 0, height: preset?.height ?? 0, seconds: lengths.length ? seconds : null } : undefined;
    if (await departmentStore.newJob(dept.id, brief.trim(), count, { workKind: GROUP_KIND[group], format })) {
      setBrief("");
      props.onStarted();
    }
  };
  return (
    <form
      className="med-review"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <section className="med-field">
        <h5>Description</h5>
        <textarea
          ref={briefRef}
          className="med-input"
          rows={6}
          value={brief}
          maxLength={2000}
          placeholder={`Describe the ${words.one} you want: what it shows, the mood, any words it must say…`}
          aria-label={`New ${words.one}: description`}
          onChange={(e) => setBrief(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
      </section>
      {formats.length > 0 && (
        <section className="med-field">
          <h5>Ratio</h5>
          <span className="med-seg is-wide" role="group" aria-label="Ratio">
            {formats.map((f) => (
              <button key={f.id} type="button" tabIndex={-1} aria-pressed={f.id === formatId} title={`${f.name}, ${f.width} × ${f.height}`} onClick={() => setFormatId(f.id)}>
                {ratio(f.width, f.height)}
              </button>
            ))}
          </span>
        </section>
      )}
      {lengths.length > 0 && (
        <section className="med-field">
          <h5>Length</h5>
          <span className="med-seg is-wide" role="group" aria-label="Length">
            {lengths.map((s) => (
              <button key={s} type="button" tabIndex={-1} aria-pressed={s === seconds} onClick={() => setSeconds(s)}>
                {s} s
              </button>
            ))}
          </span>
        </section>
      )}
      <section className="med-field">
        <h5>Options to make</h5>
        <span className="med-seg is-wide" role="group" aria-label="How many">
          {Array.from({ length: Math.min(4, kind.maxCount) }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" tabIndex={-1} aria-pressed={n === count} onClick={() => setCount(n)}>
              {n}
            </button>
          ))}
        </span>
      </section>
      {blocked && <p className="med-failed-reason">{blocked}</p>}
      <div className="med-review-foot is-end">
        <span className="med-quiet">A free maker takes it</span>
        <button type="submit" className="med-btn is-dark" disabled={!brief.trim() || !!blocked || !!busy.job}>
          {busy.job ? "Starting…" : `Make ${plural(count, words.one, words.many)}`}
        </button>
      </div>
    </form>
  );
}
