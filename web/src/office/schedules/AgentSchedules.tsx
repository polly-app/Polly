// An agent's Schedules: timed messages Polly sends the agent, like a standing task. The list (each
// schedule as a plain sentence, its message, the next run, the last run and what went wrong when
// something did, an on/off switch, Run now, edit, delete), the editor (name, message, a timing
// picker with presets and a live "Next" preview) and an empty state with starters. Works on the
// backend or, with none, on the in-memory demo.

import { type KeyboardEvent, type ReactNode, useEffect, useId, useState } from "react";
import { forAgent, trouble } from "./schedulesState";
import { schedulesStore, useSchedules } from "./schedulesStore";
import { DAY_SHORT, describe, fromPreset, MAX_HOURS, MAX_MINUTES, MIN_MINUTES, nextAfter, PRESETS, type Preset, presetOf, problem, timing, tidy, when } from "./timing";
import type { Every, Schedule, Timing } from "./types";
import "./schedules.css";

type Draft = { name: string; message: string; timing: Timing; preset: Preset };

const STARTERS: { name: string; message: (who: string) => string; timing: Timing; icon: ReactNode }[] = [
  {
    name: "Morning briefing",
    message: () => "Look over what came in since yesterday and give me a short briefing: what needs me today, and what can wait.",
    timing: timing("weekdays", { at: "08:00" }),
    icon: <path d="M12 3v2M5.6 5.6l1.4 1.4M3 12h2M19 12h2M17 7l1.4-1.4M7 16a5 5 0 1 1 10 0M3 19h18" />,
  },
  {
    name: "Friday wrap-up",
    message: () => "Sum up what you got done this week and what is still open, in five lines or fewer.",
    timing: timing("week", { days: [4], at: "16:00" }),
    icon: <path d="M8 3v3M16 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM9 14l2 2 4-4" />,
  },
  {
    name: "Check in",
    message: () => "Check for anything new since your last check. Tell me only if something needs me.",
    timing: timing("hours", { interval: 3, at: "09:00" }),
    icon: <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4M12 8v4l3 2" />,
  },
];

function Icon({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

const REPEAT = <path d="M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4" />;

/** Re-renders now and then, so "Today" and "Tomorrow" stay right. */
function useNow(every = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}

const blank = (): Draft => ({ name: "", message: "", timing: tidy(timing("weekdays", { at: "08:00" })), preset: "weekdays" });
const fromSchedule = (r: Schedule): Draft => ({ name: r.name, message: r.message, timing: r.timing, preset: presetOf(r.timing) });

/** `templateId`: the marketplace template the agent was hired from; the demo seeds its schedules. */
export function AgentSchedules({ agentId, name, templateId }: { agentId: string; name: string; templateId?: string | null }) {
  const s = useSchedules();
  const now = useNow();
  // "new", a schedule id being edited, or null.
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(blank);

  useEffect(() => {
    schedulesStore.start();
    schedulesStore.watch(agentId, name, templateId);
  }, [agentId, name, templateId]);

  const list = forAgent(s, agentId);
  const loading = s.link === "connecting" && list.length === 0;

  const openNew = (d: Draft = blank()) => {
    setDraft(d);
    setEditing("new");
  };
  const openEdit = (r: Schedule) => {
    setDraft(fromSchedule(r));
    setEditing(r.id);
  };
  const close = () => setEditing(null);
  const save = async () => {
    const body = { name: draft.name.trim(), message: draft.message.trim(), timing: tidy(draft.timing) };
    const done = editing === "new" ? await schedulesStore.add(agentId, body) : editing ? await schedulesStore.update(editing, body) : null;
    if (done) close();
  };
  const saving = editing !== null && s.busy[editing === "new" ? `new:${agentId}` : editing] === "save";

  const editor = (
    <ScheduleEditor draft={draft} onChange={setDraft} onCancel={close} onSave={save} saving={saving} isNew={editing === "new"} who={name} now={now} />
  );

  return (
    <section className="pf rh" aria-labelledby={`rh-title-${agentId}`}>
      <header className="rh-head">
        <div className="rh-head-text">
          <h3 id={`rh-title-${agentId}`} className="rh-title">
            Schedules
          </h3>
          <p className="rh-sub">Messages Polly sends {name} at set times, like a standing task.</p>
        </div>
        {list.length > 0 && editing !== "new" && (
          <button type="button" className="pf-btn-soft rh-new" onClick={() => openNew()}>
            <Icon size={14}>
              <path d="M12 5v14M5 12h14" />
            </Icon>
            New schedule
          </button>
        )}
      </header>

      {s.failed && (
        <div className="rh-alert" role="alert">
          <span>{s.failed}</span>
          <button type="button" className="rh-text-btn" onClick={() => schedulesStore.dismissFailure()}>
            Dismiss
          </button>
        </div>
      )}

      {editing === "new" && editor}

      {loading ? (
        <p className="rh-loading">Loading schedules…</p>
      ) : list.length === 0 && editing !== "new" ? (
        <Empty who={name} onStart={(d) => openNew(d)} />
      ) : (
        <ul className="rh-list">
          {list.map((r) =>
            editing === r.id ? (
              <li key={r.id}>{editor}</li>
            ) : (
              <li key={r.id}>
                <ScheduleRow schedule={r} who={name} busy={s.busy[r.id]} now={now} onEdit={() => openEdit(r)} />
              </li>
            ),
          )}
        </ul>
      )}
      {s.link === "demo" && <p className="rh-foot">Demo data: Polly's backend is not connected, so nothing is sent.</p>}
    </section>
  );
}

// --- One schedule ----------------------------------------------------------------------------------

function ScheduleRow({ schedule: r, who, busy, now, onEdit }: { schedule: Schedule; who: string; busy?: string; now: number; onEdit: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const problemLine = trouble(r, (ms) => when(ms, now));
  const origin = r.source === "template" ? "From template" : r.source === "agent" ? `Set up by ${who}` : null;
  return (
    <article className="rh-item" data-off={!r.enabled || undefined}>
      <div className="rh-item-main">
        <div className="rh-item-top">
          <h4 className="rh-name">{r.name}</h4>
          {origin && <span className="rh-origin">{origin}</span>}
        </div>
        <p className="rh-when">
          <Icon size={14}>{REPEAT}</Icon>
          {describe(r.timing)}
        </p>
        <p className="rh-msg">{r.message}</p>
        <p className="rh-meta">
          {r.enabled ? <span>Next {r.nextRunAt ? when(r.nextRunAt * 1000, now) : "not scheduled"}</span> : <span>Off</span>}
          {r.lastRunAt && <span>Last run {when(r.lastRunAt * 1000, now)}</span>}
        </p>
        {problemLine && (
          <p className="rh-trouble" data-tone={problemLine.tone}>
            {problemLine.text}
          </p>
        )}
      </div>
      <div className="rh-side">
        <Switch on={r.enabled} label={`${r.name}: ${r.enabled ? "on" : "off"}`} disabled={busy === "save"} onChange={(on) => void schedulesStore.update(r.id, { enabled: on })} />
        {confirm ? (
          <div className="rh-confirm" role="group" aria-label="Delete this schedule?">
            <span>Delete?</span>
            <button type="button" className="pf-btn pf-danger rh-sm" disabled={busy === "delete"} onClick={() => void schedulesStore.remove(r.id)}>
              Delete
            </button>
            <button type="button" className="pf-btn-soft rh-sm" onClick={() => setConfirm(false)}>
              Keep
            </button>
          </div>
        ) : (
          <div className="rh-actions">
            <button type="button" className="pf-btn-soft rh-sm" disabled={!!busy || r.waiting} onClick={() => void schedulesStore.run(r.id)}>
              <Icon size={13}>
                <path d="M7 5l11 7-11 7V5Z" />
              </Icon>
              {busy === "run" ? "Sending…" : "Run now"}
            </button>
            <button type="button" className="rh-icon-btn" aria-label={`Edit ${r.name}`} title="Edit" onClick={onEdit}>
              <Icon size={15}>
                <path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" />
              </Icon>
            </button>
            <button type="button" className="rh-icon-btn" aria-label={`Delete ${r.name}`} title="Delete" onClick={() => setConfirm(true)}>
              <Icon size={15}>
                <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
              </Icon>
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="rh-switch" disabled={disabled} onClick={() => onChange(!on)}>
      <span className="rh-switch-knob" />
    </button>
  );
}

// --- Empty state ---------------------------------------------------------------------------------

function Empty({ who, onStart }: { who: string; onStart: (d: Draft) => void }) {
  return (
    <div className="rh-empty">
      <div className="rh-empty-text">
        <p className="rh-empty-title">No schedules yet</p>
        <p className="rh-empty-sub">
          A schedule sends {who} a message on a timing, so regular work happens without asking each time. Start from one of these, or make your own.
        </p>
      </div>
      <div className="rh-starters">
        {STARTERS.map((st) => (
          <button
            key={st.name}
            type="button"
            className="rh-starter"
            onClick={() => onStart({ name: st.name, message: st.message(who), timing: tidy(st.timing), preset: presetOf(st.timing) })}
          >
            <span className="rh-starter-icon">
              <Icon size={16}>{st.icon}</Icon>
            </span>
            <span className="rh-starter-name">{st.name}</span>
            <span className="rh-starter-when">{describe(st.timing)}</span>
          </button>
        ))}
        <button type="button" className="rh-starter rh-starter-own" onClick={() => onStart(blank())}>
          <span className="rh-starter-icon">
            <Icon size={16}>
              <path d="M12 5v14M5 12h14" />
            </Icon>
          </span>
          <span className="rh-starter-name">New schedule</span>
          <span className="rh-starter-when">Your own message and time</span>
        </button>
      </div>
    </div>
  );
}

// --- Editor --------------------------------------------------------------------------------------

const CUSTOM_KINDS: { every: Every; label: string }[] = [
  { every: "minutes", label: "Every N minutes" },
  { every: "hours", label: "Every N hours" },
  { every: "day", label: "Every day" },
  { every: "weekdays", label: "Every weekday" },
  { every: "week", label: "On days of the week" },
  { every: "month", label: "Once a month" },
];

function defaultsFor(every: Every, current: Timing): Timing {
  const at = current.every === "minutes" || current.every === "hours" ? null : current.at;
  if (every === "minutes") return timing("minutes", { interval: 30 });
  if (every === "hours") return timing("hours", { interval: 2 });
  if (every === "week") return timing("week", { days: current.days.length ? current.days : [0], at: at ?? "09:00" });
  if (every === "month") return timing("month", { dayOfMonth: current.dayOfMonth ?? 1, at: at ?? "09:00" });
  return timing(every, { at: at ?? "08:00" });
}

function ScheduleEditor({
  draft,
  onChange,
  onCancel,
  onSave,
  saving,
  isNew,
  who,
  now,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
  isNew: boolean;
  who: string;
  now: number;
}) {
  const id = useId();
  const sch = draft.timing;
  const set = (patch: Partial<Timing>) => onChange({ ...draft, timing: { ...sch, ...patch } });
  const issue = problem(sch);
  const next = issue ? null : nextAfter(tidy(sch), now);
  const ready = draft.name.trim() !== "" && draft.message.trim() !== "" && !issue;

  const onKey = (e: KeyboardEvent) => {
    // Keys typed here are for the form, not the office or the tablet.
    e.stopPropagation();
    if (e.key === "Escape") onCancel();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ready && !saving) onSave();
  };

  const pick = (p: Preset) => onChange({ ...draft, preset: p, timing: p === "custom" ? sch : fromPreset(p, sch, new Date(now)) });

  const timeField = (label: string) => (
    <label className="rh-inline">
      <span>{label}</span>
      <input type="time" className="pf-input rh-time" value={sch.at ?? "00:00"} step={60} onChange={(e) => set({ at: e.target.value || null })} />
    </label>
  );
  const intervalField = (unit: "minutes" | "hours") => (
    <>
      <label className="rh-inline">
        <span>Every</span>
        <input
          type="number"
          className="pf-input rh-num"
          min={unit === "minutes" ? MIN_MINUTES : 1}
          max={unit === "minutes" ? MAX_MINUTES : MAX_HOURS}
          step={unit === "minutes" ? 5 : 1}
          value={Number.isFinite(sch.interval) ? sch.interval : ""}
          onChange={(e) => set({ interval: e.target.value === "" ? Number.NaN : Math.round(Number(e.target.value)) })}
        />
        <span>{unit}</span>
      </label>
      <label className="rh-inline">
        <span>starting</span>
        <input type="time" className="pf-input rh-time" value={sch.at ?? "00:00"} step={60} onChange={(e) => set({ at: e.target.value === "00:00" || !e.target.value ? null : e.target.value })} />
      </label>
    </>
  );

  const fields = () => {
    switch (sch.every) {
      case "minutes":
        return intervalField("minutes");
      case "hours":
        return intervalField("hours");
      case "day":
      case "weekdays":
        return timeField("At");
      case "week":
        return (
          <>
            <div className="rh-days" role="group" aria-label="Days">
              {DAY_SHORT.map((d, i) => {
                const on = sch.days.includes(i);
                return (
                  <button key={d} type="button" className="rh-day" aria-pressed={on} onClick={() => set({ days: on ? sch.days.filter((x) => x !== i) : [...sch.days, i].sort((a, b) => a - b) })}>
                    {d.slice(0, 2)}
                  </button>
                );
              })}
            </div>
            {timeField("at")}
          </>
        );
      case "month":
        return (
          <>
            <label className="rh-inline">
              <span>On day</span>
              <input
                type="number"
                className="pf-input rh-num"
                min={1}
                max={31}
                value={sch.dayOfMonth ?? ""}
                onChange={(e) => set({ dayOfMonth: e.target.value === "" ? null : Math.round(Number(e.target.value)) })}
              />
            </label>
            {timeField("at")}
          </>
        );
    }
  };

  return (
    <form
      className="rh-editor"
      onKeyDown={onKey}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !saving) onSave();
      }}
    >
      <p className="rh-editor-title">{isNew ? "New schedule" : "Edit schedule"}</p>
      <label className="rh-field" htmlFor={`${id}-name`}>
        <span className="rh-label">Name</span>
        <input id={`${id}-name`} className="pf-input" maxLength={60} placeholder="Morning inbox" value={draft.name} autoFocus={isNew} onChange={(e) => onChange({ ...draft, name: e.target.value })} />
      </label>
      <label className="rh-field" htmlFor={`${id}-msg`}>
        <span className="rh-label">Message</span>
        <textarea
          id={`${id}-msg`}
          className="pf-input rh-textarea"
          rows={4}
          maxLength={4000}
          placeholder={`What ${who} is asked each time, like “Triage my inbox and draft replies.”`}
          value={draft.message}
          onChange={(e) => onChange({ ...draft, message: e.target.value })}
        />
      </label>

      <div className="rh-field">
        <span className="rh-label">When</span>
        <div className="rh-presets" role="radiogroup" aria-label="Timing">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={draft.preset === p.id} className="rh-preset" onClick={() => pick(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="rh-when-fields">
          {draft.preset === "custom" && (
            <label className="rh-inline">
              <span>Repeat</span>
              <select className="pf-input rh-select" value={sch.every} onChange={(e) => onChange({ ...draft, timing: defaultsFor(e.target.value as Every, sch) })}>
                {CUSTOM_KINDS.map((k) => (
                  <option key={k.every} value={k.every}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {fields()}
        </div>
        <p className="rh-preview" data-bad={issue ? true : undefined} aria-live="polite">
          {issue ?? (
            <>
              <span className="rh-preview-say">{describe(tidy(sch))}</span>
              <span className="rh-preview-next">Next: {next ? when(next, now) : "never"}</span>
            </>
          )}
        </p>
      </div>

      <div className="rh-editor-foot">
        <span className="rh-keys">⌘↩ to save · Esc to cancel</span>
        <button type="button" className="pf-btn-soft" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="pf-btn pf-accent" disabled={!ready || saving}>
          {saving ? "Saving…" : isNew ? "Add schedule" : "Save"}
        </button>
      </div>
    </form>
  );
}
