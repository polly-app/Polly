// Settings › You: the profile from the office setup, to change later. Your character, your name
// and what agents call you, what you do, what you want help with, a line about your work and the
// rules for every agent. One Save for all of it (the character changes at once, as in the setup),
// and a way to go through the whole setup again.

import { useEffect, useMemo, useState } from "react";
import { agentStore, useAgentStore } from "../agents/agentStore";
import { useCharacterState } from "../characters/store";
import { avatarById } from "../characters/catalog";
import { Face } from "../hub/Face";
import { type Draft, fromProfile, profilePatch, type SetDraft } from "./Onboarding";
import { FocusStep, LookStep, RulesField, YouStep } from "./steps";
import { setupAgain } from "./SetupAgain";
import "./onboarding.css";

function Panel({ title, trailing, children }: { title: string; trailing?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="set-panel">
      <header>
        <h4>{title}</h4>
        {trailing}
      </header>
      {children}
    </section>
  );
}

const same = (a: Draft, b: Draft) => JSON.stringify(profilePatch(a)) === JSON.stringify(profilePatch(b));

export function ProfileSettings() {
  const { connection, profile } = useAgentStore();
  const { user } = useCharacterState();
  const live = connection === "connected";
  const saved = useMemo(() => fromProfile(profile, user.avatar), [profile, user.avatar]);
  const [draft, setDraft] = useState<Draft>(saved);
  const [looks, setLooks] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const set: SetDraft = (patch) => {
    setNote(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  useEffect(() => {
    if (live) void agentStore.loadProfile();
  }, [live]);
  // A profile read later (or changed by the setup) replaces an untouched draft.
  const [base, setBase] = useState(saved);
  useEffect(() => {
    if (same(saved, base)) return;
    setDraft((d) => (same(d, base) ? saved : d));
    setBase(saved);
  }, [saved, base]);

  const dirty = !same(draft, saved);
  const save = async () => {
    setSaving(true);
    try {
      await agentStore.saveProfile(profilePatch(draft));
      setNote({ text: "Saved. Every agent is told with its next message." });
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "That was not saved.", bad: true });
    } finally {
      setSaving(false);
    }
  };

  if (!live)
    return (
      <Panel title="Profile">
        <p className="set-help">Connect Polly's backend to set who your agents work for. This is the built-in demo.</p>
      </Panel>
    );

  const call = draft.callMe.trim() || draft.name.trim().split(/\s+/)[0] || "";
  return (
    <div className="onb-form pfm">
      <Panel
        title="Your character"
        trailing={
          <button type="button" className="apps-btn" onClick={() => setLooks(!looks)}>
            {looks ? "Done" : "Change"}
          </button>
        }
      >
        <div className="pfm-me">
          <Face avatar={draft.avatar} size="xl" alive />
          <span>
            <b>{draft.name.trim() || "Your name"}</b>
            <small>
              {avatarById(draft.avatar).label}
              {call ? ` · Agents call you ${call}` : ""}
            </small>
          </span>
        </div>
        {looks && <LookStep draft={draft} set={set} />}
      </Panel>

      <Panel title="About you">
        <YouStep draft={draft} set={set} autoFocus={false} />
      </Panel>

      <Panel title="What you want help with">
        <FocusStep draft={draft} set={set} />
      </Panel>

      <Panel title="House rules">
        <RulesField draft={draft} set={set} />
      </Panel>

      <div className="pfm-bar" data-dirty={dirty || undefined}>
        <span role="status" className={note?.bad ? "is-bad" : undefined}>
          {note?.text ?? (dirty ? "You have changes that are not saved." : "Every agent reads this at the start of each chat.")}
        </span>
        {dirty && (
          <button type="button" className="apps-btn" disabled={saving} onClick={() => setDraft(saved)}>
            Undo
          </button>
        )}
        <button type="button" className="apps-btn is-go" disabled={!dirty || saving || !draft.name.trim()} onClick={() => void save()}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>

      <Panel title="Office setup">
        <div className="pfm-again">
          <p className="set-help">Go through the setup again: your character, the harness, new hires, apps and rules. Your answers are kept.</p>
          <button type="button" className="apps-btn" onClick={() => setupAgain.open()}>
            Run the setup again
          </button>
        </div>
      </Panel>
    </div>
  );
}
