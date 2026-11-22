// An agent's memory, or the office memory every agent shares: what it knows in sections (facts and
// decisions, lessons, about you, avoid, open threads), each entry with where it came from, and the
// journal of its days. The user adds, edits, pins and removes entries; agents write through tools.
// The files are plain markdown in Polly's data folder ("Show in Finder").

import { useCallback, useEffect, useState } from "react";
import { hubStore, useHub } from "../hub/hubStore";
import { OFFICE, type Entry, type Memory, type Section } from "./types";
import "./memory.css";

type Props = {
  /** An agent id, or "office". */
  scope: string;
  /** Whose memory, in words ("Thia's", "The office's"). */
  owner: string;
  /** Names of agents by id, for "written by". */
  names?: Record<string, string>;
};

const SOURCE: Record<Entry["source"], string> = { user: "From you", agent: "Noticed", content: "Read in an app or page" };

function day(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function useMemory(scope: string): { memory: Memory | null; error: string; reload: () => void } {
  const { status } = useHub();
  const [memory, setMemory] = useState<Memory | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => {
    hubStore.request<Memory>("GET", `/memory/${encodeURIComponent(scope)}`).then(
      (m) => {
        setMemory(m);
        setError("");
      },
      (e: unknown) => setError(e instanceof Error ? e.message : "Memory could not be read."),
    );
  }, [scope]);
  useEffect(() => {
    if (status.source === "connecting") return;
    reload();
    return hubStore.onEvent((e) => {
      if (e.type === "memory.updated" && e.scope === scope) reload();
    });
  }, [reload, scope, status.source]);
  return { memory, error, reload };
}

export function MemoryView({ scope, owner, names = {} }: Props) {
  const { memory, error, reload } = useMemory(scope);
  const [tab, setTab] = useState<"sections" | "journal">("sections");
  const [forgetting, setForgetting] = useState(false);
  const [problem, setProblem] = useState("");
  const base = `/memory/${encodeURIComponent(scope)}`;

  const act = async (fn: () => Promise<unknown>) => {
    setProblem("");
    try {
      await fn();
      reload();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That did not save.");
    }
  };

  if (error && !memory) return <p className="mem-note is-bad">{error}</p>;
  if (!memory) return <p className="mem-note">Reading memory…</p>;
  const total = memory.sections.reduce((n, s) => n + s.entries.length, 0);

  return (
    <div className="mem">
      <div className="mem-head">
        <div className="mem-seg" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "sections"} tabIndex={-1} onClick={() => setTab("sections")}>
            What {scope === OFFICE ? "the office" : "it"} knows <span>{total}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === "journal"} tabIndex={-1} onClick={() => setTab("journal")}>
            Journal <span>{memory.journal.length}</span>
          </button>
        </div>
        <div className="mem-tools">
          <button type="button" className="mem-link" tabIndex={-1} onClick={() => void act(() => hubStore.request("POST", `${base}/reveal`))} title={memory.path}>
            Show in Finder
          </button>
          {total > 0 &&
            (forgetting ? (
              <span className="mem-confirm">
                Forget all of {owner} memory?
                <button type="button" className="mem-link is-bad" tabIndex={-1} onClick={() => void act(() => hubStore.request("DELETE", base)).then(() => setForgetting(false))}>
                  Forget
                </button>
                <button type="button" className="mem-link" tabIndex={-1} onClick={() => setForgetting(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" className="mem-link" tabIndex={-1} onClick={() => setForgetting(true)}>
                Forget everything
              </button>
            ))}
        </div>
      </div>
      {problem && <p className="mem-note is-bad">{problem}</p>}

      {tab === "sections" ? (
        <div className="mem-sections">
          {memory.sections.map((section) => (
            <SectionCard key={section.key} section={section} names={names} base={base} act={act} />
          ))}
        </div>
      ) : memory.journal.length === 0 ? (
        <p className="mem-empty">Nothing in the journal yet. {scope === OFFICE ? "Hires and departures are logged here, and agents add notes everyone should see." : "A short line is added after each piece of real work."}</p>
      ) : (
        <ol className="mem-journal">
          {memory.journal.map((d) => (
            <li key={d.day}>
              <h5>{new Date(`${d.day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</h5>
              <ul>
                {d.lines.map((line, i) => (
                  <li key={i}>
                    <time>{line.slice(0, 5)}</time>
                    <span>{line.slice(6)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function SectionCard({ section, names, base, act }: { section: Section; names: Record<string, string>; base: string; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const add = () => {
    const t = text.trim();
    if (!t) return;
    void act(() => hubStore.request("POST", `${base}/entries`, { section: section.key, text: t, source: "user" })).then(() => {
      setText("");
      setAdding(false);
    });
  };
  return (
    <section className="mem-card" data-section={section.key}>
      <header>
        <h4>
          {section.title}
          <span>{section.entries.length}</span>
        </h4>
        <button type="button" className="mem-add" tabIndex={-1} onClick={() => setAdding((v) => !v)} aria-label={`Add to ${section.title}`}>
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
            <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      {section.entries.length === 0 && !adding && <p className="mem-hint">{section.hint}</p>}
      {adding && (
        <form
          className="mem-new"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input autoFocus value={text} maxLength={600} placeholder={section.hint} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="mem-save" tabIndex={-1} disabled={!text.trim()}>
            Add
          </button>
        </form>
      )}
      <ul className="mem-entries">
        {section.entries.map((e) => (
          <EntryRow key={e.id} entry={e} names={names} base={base} act={act} />
        ))}
      </ul>
    </section>
  );
}

function EntryRow({ entry: e, names, base, act }: { entry: Entry; names: Record<string, string>; base: string; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(e.text);
  const url = `${base}/entries/${encodeURIComponent(e.id)}`;
  const by = e.by === "user" || !e.by ? "you" : (names[e.by] ?? "an agent");
  return (
    <li className="mem-entry" data-pinned={e.pinned || undefined} data-source={e.source}>
      {editing ? (
        <form
          className="mem-new"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (text.trim()) void act(() => hubStore.request("PATCH", url, { text: text.trim() })).then(() => setEditing(false));
          }}
        >
          <input autoFocus value={text} maxLength={600} onChange={(ev) => setText(ev.target.value)} />
          <button type="submit" className="mem-save" tabIndex={-1}>
            Save
          </button>
          <button type="button" className="mem-link" tabIndex={-1} onClick={() => setEditing(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <>
          <p>{e.text}</p>
          <div className="mem-meta">
            {e.pinned && <span className="mem-chip is-pin">Pinned</span>}
            <span className="mem-chip" data-source={e.source}>
              {SOURCE[e.source]}
            </span>
            <span>
              by {by} · {day(e.createdAt)}
            </span>
            <span className="mem-actions">
              <button type="button" tabIndex={-1} onClick={() => void act(() => hubStore.request("PATCH", url, { pinned: !e.pinned }))}>
                {e.pinned ? "Unpin" : "Pin"}
              </button>
              <button type="button" tabIndex={-1} onClick={() => setEditing(true)}>
                Edit
              </button>
              <button type="button" tabIndex={-1} className="is-bad" onClick={() => void act(() => hubStore.request("DELETE", url))}>
                Remove
              </button>
            </span>
          </div>
        </>
      )}
    </li>
  );
}
