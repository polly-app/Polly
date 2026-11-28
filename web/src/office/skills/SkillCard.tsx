// A skill an agent wrote, as a card in its chat. A new skill, or a change to someone else's,
// waits for the user: read it, edit it, choose who has it, then Save or Not now. A change the
// agent made to one of its own skills is already saved; the card says so and offers Undo while
// it is still the skill's latest change.

import { useState } from "react";
import { hubStore } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { appsUi } from "../apps/appsUi";
import { slugOf, type SkillCardData } from "./types";
import { problemOf } from "./useSkills";
import "./skills.css";

const STATUS: Record<SkillCardData["status"], { word: string; tone: "wait" | "good" | "muted" }> = {
  waiting: { word: "Waiting for you", tone: "wait" },
  saved: { word: "Saved", tone: "good" },
  declined: { word: "Not saved", tone: "muted" },
  undone: { word: "Undone", tone: "muted" },
};
const LABEL: Record<SkillCardData["kind"], string> = { new: "New skill", change: "Change to a skill", update: "Skill updated" };
const PREVIEW_LINES = 8;

export function SkillCard({ card }: { card: SkillCardData }) {
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState({ name: card.name, description: card.description, body: card.body });
  const [everyone, setEveryone] = useState(false);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const waiting = card.status === "waiting";
  const status = STATUS[card.status] ?? STATUS.saved;
  const word = card.kind === "update" && card.status === "saved" ? "Saved" : status.word;
  const lines = card.body.split("\n");
  const long = lines.length > PREVIEW_LINES;

  const act = async (what: string, path: string, body?: unknown) => {
    setBusy(what);
    setProblem("");
    try {
      await hubStore.request("POST", path, body);
      setEditing(false);
    } catch (e) {
      setProblem(problemOf(e));
    } finally {
      setBusy("");
    }
  };
  const base = `/skill-drafts/${encodeURIComponent(card.draftId)}`;
  const save = () => {
    const edit: Record<string, unknown> = {};
    if (editing) {
      if (card.kind === "new" && draft.name !== card.name) edit.name = draft.name;
      if (draft.description !== card.description) edit.description = draft.description;
      if (draft.body !== card.body) edit.body = draft.body;
    }
    if (card.kind === "new") edit.everyone = everyone;
    void act("save", `${base}/save`, edit);
  };

  return (
    <section className="skc" data-status={card.status} aria-label={card.title}>
      <header className="skc-head">
        <span className="skc-icon" aria-hidden>
          <svg viewBox="0 0 16 16" width="16" height="16">
            <path d="M3 2.5h7.5L13 5v8.5H3z M10.5 2.5V5H13 M5.5 8h5M5.5 10.5h3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
        </span>
        <span className="skc-head-text">
          <span className="skc-label">{card.agentName ? `${LABEL[card.kind]} · ${card.agentName}` : LABEL[card.kind]}</span>
          <b className="skc-name">{card.name}</b>
        </span>
        <span className="skc-status" data-tone={status.tone}>
          {word}
        </span>
      </header>

      {editing ? (
        <div className="sk-fields">
          {card.kind === "new" && (
            <label>
              <span>Name</span>
              <input value={draft.name} maxLength={64} spellCheck={false} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onBlur={() => setDraft((d) => ({ ...d, name: slugOf(d.name) || card.name }))} />
            </label>
          )}
          <label>
            <span>When to use it</span>
            <input value={draft.description} maxLength={1024} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </label>
          <label className="is-wide">
            <span>Steps</span>
            <textarea rows={Math.min(20, Math.max(6, draft.body.split("\n").length + 1))} value={draft.body} spellCheck={false} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </label>
        </div>
      ) : (
        <>
          <p className="skc-desc">{card.description}</p>
          {card.why && <p className="skc-why">{card.why}</p>}
          {card.status !== "declined" && card.status !== "undone" && (
            <div className="skc-steps">
              <pre>{expanded || !long ? card.body : lines.slice(0, PREVIEW_LINES).join("\n")}</pre>
              {long && (
                <button type="button" className="sk-link" tabIndex={-1} onClick={() => setExpanded((v) => !v)}>
                  {expanded ? "Show less" : `Show all ${lines.length} lines`}
                </button>
              )}
            </div>
          )}
        </>
      )}

      {problem && <p className="sk-note is-bad">{problem}</p>}

      {waiting ? (
        <div className="sk-actions">
          {card.kind === "new" && (
            <label className="sk-check">
              <input type="checkbox" checked={everyone} tabIndex={-1} onChange={(e) => setEveryone(e.target.checked)} />
              Every agent can use it
            </label>
          )}
          <span className="sk-grow" />
          <button type="button" className="sk-btn" tabIndex={-1} disabled={!!busy} onClick={() => (editing ? (setEditing(false), setDraft({ name: card.name, description: card.description, body: card.body })) : setEditing(true))}>
            {editing ? "Cancel edit" : "Edit"}
          </button>
          <button type="button" className="sk-btn" tabIndex={-1} disabled={!!busy} onClick={() => void act("decline", `${base}/decline`)}>
            Not now
          </button>
          <button type="button" className="sk-btn is-go" tabIndex={-1} disabled={!!busy || !draft.description.trim() || !draft.body.trim()} onClick={save}>
            {busy === "save" ? "Saving…" : card.kind === "new" ? "Save skill" : "Save change"}
          </button>
        </div>
      ) : card.status === "saved" ? (
        <div className="sk-actions">
          <button
            type="button"
            className="sk-link"
            tabIndex={-1}
            onClick={() => {
              hubUi.setTab("settings");
              appsUi.openPanel("skills");
            }}
          >
            Open in Skills
          </button>
          <span className="sk-grow" />
          {card.canUndo && (
            <button type="button" className="sk-btn" tabIndex={-1} disabled={!!busy} onClick={() => void act("undo", `${base}/undo`)}>
              {busy === "undo" ? "Undoing…" : card.kind === "new" ? "Undo, remove it" : "Undo"}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
