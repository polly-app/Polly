// The office's skills: step-by-step how-tos agents read when a task calls for one. In Settings it
// is the whole library; on an agent's profile (`agentId`) it splits into the skills the agent has
// and the others, each with a switch to give or take it. A row opens the skill in place: its
// line, its steps, who has it, Undo, Show in Finder and Remove. "New skill" writes one by hand;
// "Import" brings skills in from Claude Code, Codex, Cursor, Kiro and other tools' folders.

import { useEffect, useMemo, useRef, useState } from "react";
import { hubStore, useHub } from "../hub/hubStore";
import { accessFor, hasSkill, type Importable, type SkillDetail, type SkillInfo, slugOf } from "./types";
import { problemOf, useSkills } from "./useSkills";
import "./skills.css";

type Props = {
  /** On a profile: the agent whose skills these are. */
  agentId?: string;
  agentName?: string;
};

function ago(ts: number): string {
  if (!ts) return "";
  const days = Math.floor((Date.now() / 1000 - ts) / 86400);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return new Date(ts * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function SkillsLibrary({ agentId, agentName }: Props) {
  const { data } = useHub();
  const { skills, error, demo } = useSkills();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [mode, setMode] = useState<"list" | "new" | "import">("list");
  const [problem, setProblem] = useState("");
  const names = useMemo(() => Object.fromEntries(data.agents.map((a) => [a.id, a.name])), [data.agents]);
  const allAgents = useMemo(() => data.agents.map((a) => a.id), [data.agents]);

  if (demo) return <p className="sk-note">Skills live in Polly's app. Open it to see and change them.</p>;
  if (error && !skills) return <p className="sk-note is-bad">{error}</p>;
  if (!skills) return <p className="sk-note">Reading skills…</p>;

  const q = query.trim().toLowerCase();
  const shown = skills.filter((s) => !q || s.name.includes(q) || s.description.toLowerCase().includes(q));
  const mine = agentId ? shown.filter((s) => hasSkill(s, agentId)) : shown;
  const others = agentId ? shown.filter((s) => !hasSkill(s, agentId)) : [];

  const give = async (s: SkillInfo, on: boolean) => {
    if (!agentId) return;
    setProblem("");
    try {
      await hubStore.request("PATCH", `/skills/${encodeURIComponent(s.name)}`, accessFor(s, agentId, on, allAgents));
    } catch (e) {
      setProblem(problemOf(e));
    }
  };

  const row = (s: SkillInfo) => (
    <SkillRow
      key={s.name}
      skill={s}
      names={names}
      open={open === s.name}
      onToggle={() => setOpen((o) => (o === s.name ? null : s.name))}
      has={agentId ? hasSkill(s, agentId) : undefined}
      onGive={agentId ? (on) => void give(s, on) : undefined}
      agentName={agentName}
      onRenamed={(name) => setOpen(name)}
    />
  );

  return (
    <div className="sk">
      <div className="sk-bar">
        <input className="sk-search" type="search" value={query} placeholder="Search skills" aria-label="Search skills" onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className="sk-btn" tabIndex={-1} aria-pressed={mode === "import"} onClick={() => setMode((m) => (m === "import" ? "list" : "import"))}>
          Import
        </button>
        <button type="button" className="sk-btn is-go" tabIndex={-1} aria-pressed={mode === "new"} onClick={() => setMode((m) => (m === "new" ? "list" : "new"))}>
          New skill
        </button>
      </div>
      {problem && <p className="sk-note is-bad">{problem}</p>}

      {mode === "new" && (
        <div className="sk-panel">
          <NewSkill agentId={agentId} agentName={agentName} onDone={(name) => (setMode("list"), name && setOpen(name))} />
        </div>
      )}
      {mode === "import" && (
        <div className="sk-panel">
          <ImportSkills agentId={agentId} onDone={() => setMode("list")} />
        </div>
      )}

      {skills.length === 0 ? (
        <div className="sk-empty">
          <b>No skills yet</b>
          <p>
            A skill is a how-to an agent reads before a task it has done before. Agents offer one after work worth repeating, and you decide whether to keep it. You can also write one here, or import your
            skills from Claude Code and other tools.
          </p>
        </div>
      ) : agentId ? (
        <>
          <Group title={`${agentName ?? "This agent"} has`} count={mine.length} empty={q ? "No match." : "None yet. Turn one on below, or let it save what it learns."}>
            {mine.map(row)}
          </Group>
          <Group title="Other skills in the office" count={others.length} empty={q ? "No match." : "Every skill in the office is on for it."}>
            {others.map(row)}
          </Group>
        </>
      ) : (
        <Group title="All skills" count={shown.length} empty="No match.">
          {shown.map(row)}
        </Group>
      )}
    </div>
  );
}

function Group({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) {
  return (
    <section className="sk-group">
      <h4>
        {title} <span>{count}</span>
      </h4>
      {count === 0 ? <p className="sk-hint">{empty}</p> : <ul className="sk-list">{children}</ul>}
    </section>
  );
}

function whoHas(s: SkillInfo, names: Record<string, string>): string {
  if (s.everyone) return "Every agent";
  if (s.agents.length === 0) return "No one";
  if (s.agents.length <= 2) return s.agents.map((a) => names[a] ?? "an agent").join(" and ");
  return `${s.agents.length} agents`;
}

function byLine(by: string, names: Record<string, string>): string {
  return by === "user" ? "you" : (names[by] ?? "an agent that left");
}

type RowProps = {
  skill: SkillInfo;
  names: Record<string, string>;
  open: boolean;
  onToggle: () => void;
  has?: boolean;
  onGive?: (on: boolean) => void;
  agentName?: string;
  onRenamed: (name: string) => void;
};

function SkillRow({ skill: s, names, open, onToggle, has, onGive, agentName, onRenamed }: RowProps) {
  return (
    <li className="sk-row" data-open={open || undefined}>
      <div className="sk-row-head">
        <button type="button" className="sk-row-main" tabIndex={-1} aria-expanded={open} onClick={onToggle}>
          <span className="sk-name">{s.name}</span>
          <span className="sk-desc">{s.description}</span>
          <span className="sk-meta">
            <span>{whoHas(s, names)}</span>
            <span>by {byLine(s.by, names)}</span>
            <span>{s.uses === 0 ? "Not read yet" : `Read ${s.uses === 1 ? "once" : `${s.uses} times`}, last ${ago(s.lastUsed)}`}</span>
            {s.files > 0 && <span>{s.files === 1 ? "1 file" : `${s.files} files`}</span>}
            {s.source && <span>Imported</span>}
          </span>
        </button>
        {onGive && (
          <label className="sk-switch" title={has ? `Take it from ${agentName ?? "this agent"}` : `Give it to ${agentName ?? "this agent"}`}>
            <input type="checkbox" checked={!!has} tabIndex={-1} onChange={(e) => onGive(e.target.checked)} />
            <span aria-hidden />
            <span className="sk-sr">{has ? "On" : "Off"}</span>
          </label>
        )}
      </div>
      {open && <SkillEditor name={s.name} names={names} onRenamed={onRenamed} onRemoved={onToggle} />}
    </li>
  );
}

// --- One skill, opened -------------------------------------------------------------------------

function SkillEditor({ name, names, onRenamed, onRemoved }: { name: string; names: Record<string, string>; onRenamed: (name: string) => void; onRemoved: () => void }) {
  const { data } = useHub();
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [draft, setDraft] = useState({ name: "", description: "", body: "" });
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState("");
  const [removing, setRemoving] = useState(false);
  const url = `/skills/${encodeURIComponent(name)}`;

  // The latest of both, for the event handler: a change made elsewhere (an agent, another
  // window) replaces the fields only while the user has not started editing them.
  const seen = useRef<{ detail: SkillDetail | null; draft: typeof draft }>({ detail: null, draft });
  seen.current = { detail, draft };
  useEffect(() => {
    let live = true;
    const load = (first: boolean) =>
      hubStore.request<SkillDetail>("GET", url).then(
        (d) => {
          if (!live) return;
          const { detail: old, draft: cur } = seen.current;
          const untouched = !old || (cur.name === old.name && cur.description === old.description && cur.body === old.body);
          setDetail(d);
          if (first || untouched) setDraft({ name: d.name, description: d.description, body: d.body });
        },
        (e: unknown) => {
          if (live && first) setProblem(problemOf(e, "The skill could not be read."));
        },
      );
    void load(true);
    const off = hubStore.onEvent((e) => {
      if (e.type === "skills.updated") void load(false);
    });
    return () => {
      live = false;
      off();
    };
  }, [url]);

  if (!detail) return <div className="sk-editor">{problem ? <p className="sk-note is-bad">{problem}</p> : <p className="sk-note">Opening…</p>}</div>;
  const dirty = draft.name !== detail.name || draft.description !== detail.description || draft.body !== detail.body;

  const run = async (what: string, work: () => Promise<unknown>) => {
    setBusy(what);
    setProblem("");
    try {
      await work();
      return true;
    } catch (e) {
      setProblem(problemOf(e));
      return false;
    } finally {
      setBusy("");
    }
  };
  const save = () =>
    void run("save", async () => {
      const patch: Record<string, string> = {};
      if (draft.description !== detail.description) patch.description = draft.description;
      if (draft.body !== detail.body) patch.body = draft.body;
      if (draft.name !== detail.name) patch.name = draft.name;
      const d = await hubStore.request<SkillDetail>("PATCH", url, patch);
      setDetail(d);
      setDraft({ name: d.name, description: d.description, body: d.body });
      if (d.name !== name) onRenamed(d.name);
    });
  const setAccess = (everyone: boolean, agents: string[]) =>
    void run("access", async () => setDetail(await hubStore.request<SkillDetail>("PATCH", url, { everyone, agents })));
  const changed = detail.changedBy !== detail.by || detail.updatedAt - detail.createdAt > 1;

  return (
    <div className="sk-editor">
      <div className="sk-fields">
        <label>
          <span>Name</span>
          <input value={draft.name} maxLength={64} spellCheck={false} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onBlur={() => setDraft((d) => ({ ...d, name: slugOf(d.name) || detail.name }))} />
        </label>
        <label>
          <span>When to use it</span>
          <input value={draft.description} maxLength={1024} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </label>
        <label className="is-wide">
          <span>Steps</span>
          <textarea value={draft.body} rows={Math.min(22, Math.max(8, draft.body.split("\n").length + 1))} spellCheck={false} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
        </label>
      </div>

      <div className="sk-who">
        <span className="sk-label">Who has it</span>
        <label className="sk-check">
          <input type="checkbox" checked={detail.everyone} tabIndex={-1} disabled={busy === "access"} onChange={(e) => setAccess(e.target.checked, detail.agents)} />
          Every agent
        </label>
        {!detail.everyone && (
          <div className="sk-agents">
            {data.agents.map((a) => (
              <label key={a.id} className="sk-check">
                <input
                  type="checkbox"
                  tabIndex={-1}
                  disabled={busy === "access"}
                  checked={detail.agents.includes(a.id)}
                  onChange={(e) => setAccess(false, e.target.checked ? [...detail.agents, a.id] : detail.agents.filter((x) => x !== a.id))}
                />
                {a.name}
              </label>
            ))}
          </div>
        )}
      </div>

      {detail.fileList.length > 0 && (
        <p className="sk-files">
          <span className="sk-label">Files</span>
          {detail.fileList.slice(0, 12).map((f) => (
            <code key={f}>{f}</code>
          ))}
          {detail.fileList.length > 12 && <span>and {detail.fileList.length - 12} more</span>}
        </p>
      )}
      <p className="sk-small">
        Made by {byLine(detail.by, names)} {ago(detail.createdAt)}
        {changed && `, changed by ${byLine(detail.changedBy, names)} ${ago(detail.updatedAt)}`}
        {detail.source && ` · imported from ${detail.source}`}
      </p>
      {problem && <p className="sk-note is-bad">{problem}</p>}

      <div className="sk-actions">
        {removing ? (
          <span className="sk-confirm">
            Remove {detail.name}? No agent will have it.
            <button type="button" className="sk-btn is-bad" tabIndex={-1} disabled={!!busy} onClick={() => void run("remove", () => hubStore.request("DELETE", url)).then((ok) => ok && onRemoved())}>
              Remove
            </button>
            <button type="button" className="sk-btn" tabIndex={-1} onClick={() => setRemoving(false)}>
              Keep
            </button>
          </span>
        ) : (
          <>
            <button type="button" className="sk-link" tabIndex={-1} onClick={() => void run("reveal", () => hubStore.request("POST", `${url}/reveal`))} title={detail.path}>
              Show in Finder
            </button>
            {detail.versions > 0 && (
              <button
                type="button"
                className="sk-link"
                tabIndex={-1}
                disabled={!!busy}
                onClick={() =>
                  void run("undo", async () => {
                    const d = await hubStore.request<SkillDetail>("POST", `${url}/undo`);
                    setDetail(d);
                    setDraft({ name: d.name, description: d.description, body: d.body });
                  })
                }
              >
                Undo last change
              </button>
            )}
            <button type="button" className="sk-link is-bad" tabIndex={-1} onClick={() => setRemoving(true)}>
              Remove
            </button>
            <span className="sk-grow" />
            {dirty && (
              <>
                <button type="button" className="sk-btn" tabIndex={-1} disabled={!!busy} onClick={() => setDraft({ name: detail.name, description: detail.description, body: detail.body })}>
                  Discard
                </button>
                <button type="button" className="sk-btn is-go" tabIndex={-1} disabled={!!busy || !draft.description.trim() || !draft.name.trim()} onClick={save}>
                  {busy === "save" ? "Saving…" : "Save"}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// --- A new skill by hand -----------------------------------------------------------------------

function NewSkill({ agentId, agentName, onDone }: { agentId?: string; agentName?: string; onDone: (name: string | null) => void }) {
  const [draft, setDraft] = useState({ name: "", description: "", body: "" });
  const [everyone, setEveryone] = useState(!agentId);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const ready = !!slugOf(draft.name) && !!draft.description.trim();
  const make = async () => {
    setBusy(true);
    setProblem("");
    try {
      const d = await hubStore.request<SkillDetail>("POST", "/skills", { ...draft, everyone, agents: agentId && !everyone ? [agentId] : [] });
      onDone(d.name);
    } catch (e) {
      setProblem(problemOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sk-editor">
      <div className="sk-fields">
        <label>
          <span>Name</span>
          <input autoFocus value={draft.name} maxLength={64} placeholder="weekly-sales-report" spellCheck={false} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          {draft.name && slugOf(draft.name) !== draft.name && <small>Saved as {slugOf(draft.name) || "…"}</small>}
        </label>
        <label>
          <span>When to use it</span>
          <input value={draft.description} maxLength={1024} placeholder="Build the weekly sales summary when asked for sales numbers." onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </label>
        <label className="is-wide">
          <span>Steps</span>
          <textarea rows={10} value={draft.body} spellCheck={false} placeholder={"1. Open the sales sheet.\n2. Total the week by region.\n3. Post the summary in #sales.\n\nCheck: the totals match the sheet."} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
        </label>
      </div>
      {agentId && (
        <label className="sk-check">
          <input type="checkbox" checked={everyone} tabIndex={-1} onChange={(e) => setEveryone(e.target.checked)} />
          Every agent, not only {agentName ?? "this one"}
        </label>
      )}
      {problem && <p className="sk-note is-bad">{problem}</p>}
      <div className="sk-actions">
        <span className="sk-grow" />
        <button type="button" className="sk-btn" tabIndex={-1} onClick={() => onDone(null)}>
          Cancel
        </button>
        <button type="button" className="sk-btn is-go" tabIndex={-1} disabled={busy || !ready} onClick={() => void make()}>
          {busy ? "Saving…" : "Save skill"}
        </button>
      </div>
    </div>
  );
}

// --- Import from other tools -------------------------------------------------------------------

function ImportSkills({ agentId, onDone }: { agentId?: string; onDone: () => void }) {
  const [found, setFound] = useState<Importable[] | null>(null);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [brought, setBrought] = useState<string[]>([]);
  const load = () =>
    hubStore.request<Importable[]>("GET", "/skills/importable").then(
      (list) => setFound(Array.isArray(list) ? list : []),
      (e: unknown) => setProblem(problemOf(e, "Could not look for skills.")),
    );
  useEffect(() => void load(), []);
  const bring = async (from: string) => {
    setBusy(from);
    setProblem("");
    try {
      const d = await hubStore.request<SkillDetail>("POST", "/skills/import", { path: from, everyone: !agentId, agents: agentId ? [agentId] : [] });
      setBrought((b) => [...b, d.name]);
      if (from === path) setPath("");
      void load();
    } catch (e) {
      setProblem(problemOf(e));
    } finally {
      setBusy("");
    }
  };
  const groups = new Map<string, Importable[]>();
  for (const s of found ?? []) groups.set(s.where, [...(groups.get(s.where) ?? []), s]);

  return (
    <div className="sk-import">
      <p className="sk-small">
        Skills in your other tools' folders (Claude Code, Codex, Cursor, Kiro and others) are copied into Polly, so every harness can use them.{" "}
        {agentId ? "Imported skills are on for this agent; share them from Settings." : "Imported skills are on for every agent."}
      </p>
      {found === null ? (
        <p className="sk-note">Looking…</p>
      ) : found.length === 0 ? (
        <p className="sk-hint">No skills found in ~/.claude/skills, ~/.agents/skills, ~/.codex/skills and the other usual folders.</p>
      ) : (
        [...groups].map(([where, list]) => (
          <section key={where} className="sk-import-group">
            <h5>{where}</h5>
            <ul>
              {list.map((s) => (
                <li key={s.path}>
                  <span className="sk-import-text">
                    <b>{s.name}</b>
                    <span>{s.description || "No description"}</span>
                  </span>
                  {s.taken ? (
                    <span className="sk-tag">{brought.includes(s.name) ? "Imported" : "In Polly"}</span>
                  ) : (
                    <button type="button" className="sk-btn is-small" tabIndex={-1} disabled={!!busy} onClick={() => void bring(s.path)}>
                      {busy === s.path ? "Importing…" : "Import"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <form
        className="sk-path"
        onSubmit={(e) => {
          e.preventDefault();
          if (path.trim()) void bring(path.trim());
        }}
      >
        <input value={path} placeholder="Or a skill folder's full path, like ~/Developer/skills/pdf-forms" spellCheck={false} onChange={(e) => setPath(e.target.value)} />
        <button type="submit" className="sk-btn" tabIndex={-1} disabled={!path.trim() || !!busy}>
          Import
        </button>
      </form>
      {problem && <p className="sk-note is-bad">{problem}</p>}
      <div className="sk-actions">
        <span className="sk-grow" />
        <button type="button" className="sk-btn" tabIndex={-1} onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
