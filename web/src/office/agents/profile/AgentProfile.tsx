// An agent's profile: a full page over its chat, opened from the chat header, a card or right
// after hiring. The agent's banner across the top with its face on it; sections for what it is,
// its instructions, memory, skills, apps, schedules, computer and setup. Profile, instructions and computer
// edit one draft that a single save bar saves; apps, memory, skills and schedules save as they change.

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useAgentAvatars } from "../../hub/avatars";
import { useEscape } from "../../hub/escape";
import { Face } from "../../hub/Face";
import { STATE_LABEL } from "../../hub/hubState";
import { hubStore, useHub } from "../../hub/hubStore";
import { hubUi, useHubUi } from "../../hub/hubUi";
import { useCatalog } from "../../marketplace/useMarket";
import { MemoryView, useMemory } from "../../memory/MemoryView";
import { OFFICE } from "../../memory/types";
import { AgentSchedules } from "../../schedules/AgentSchedules";
import { schedulesStore, useSchedules } from "../../schedules/schedulesStore";
import { SkillsLibrary } from "../../skills/SkillsLibrary";
import { ShareSheet } from "../../sharing/ShareSheet";
import { hasSkill } from "../../skills/types";
import { useSkills } from "../../skills/useSkills";
import { Banner } from "../banner/Banner";
import { bannerOf } from "../banner/pattern";
import { changes, type Draft, draftOf, patchOf } from "./draft";
import { AppsSection, ComputerSection, Instructions, Overview, SetupSection } from "./sections";
import "./profile.css";

const SECTIONS = [
  ["overview", "Overview"],
  ["instructions", "Instructions"],
  ["memory", "Memory"],
  ["skills", "Skills"],
  ["apps", "Apps"],
  ["schedules", "Schedules"],
  ["computer", "Computer"],
  ["setup", "Setup"],
] as const;

export function AgentProfileLayer() {
  const ui = useHubUi();
  if (!ui.open || !ui.profileId) return null;
  const screen = typeof document === "undefined" ? null : document.querySelector(".hub-screen");
  const page = <AgentProfile key={ui.profileId} agentId={ui.profileId} section={ui.profileSection} />;
  return screen ? createPortal(page, screen) : page;
}

function AgentProfile({ agentId, section }: { agentId: string; section: string }) {
  const { data } = useHub();
  const catalog = useCatalog();
  const avatarOf = useAgentAvatars();
  const agent = data.agents.find((a) => a.id === agentId);
  const template = agent?.templateId ? catalog.templates.find((t) => t.id === agent.templateId) : undefined;
  const base = useMemo(() => (agent ? draftOf(agent, bannerOf(agent)) : null), [agent]);
  const [draft, setDraft] = useState<Draft | null>(base);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [showChanges, setShowChanges] = useState(false);
  const [appCount, setAppCount] = useState<number | null>(null);
  const [memoryScope, setMemoryScope] = useState<"agent" | "office">("agent");
  const [sharing, setSharing] = useState(false);
  const schedules = useSchedules();
  const memory = useMemory(agentId).memory;
  const { skills } = useSkills();

  // A change from elsewhere (an event) resets an untouched draft.
  const dirty = !!(draft && base && changes(base, draft).length > 0);
  useEffect(() => {
    if (!dirty) setDraft(base);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);
  useEscape(() => hubUi.closeProfile());
  // How many apps it may use, for the tab and the overview (the Apps section keeps it fresh).
  useEffect(() => {
    hubStore.request<{ grants: { subject: { kind: string; id: string } }[] }>("GET", "/grants").then(
      (g) => setAppCount(g.grants.filter((x) => x.subject.kind === "agent" && x.subject.id === agentId).length),
      () => undefined,
    );
  }, [agentId]);
  useEffect(() => {
    schedulesStore.start();
    if (agent) schedulesStore.watch(agent.id, agent.name, agent.templateId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  if (!agent || !draft || !base) return null;
  const changed = changes(base, draft);
  const names = Object.fromEntries(data.agents.map((a) => [a.id, a.name]));
  const scheduleCount = Object.values(schedules.schedules).filter((r) => r.agentId === agent.id).length;
  const memoryCount = memory?.sections.reduce((n, s) => n + s.entries.length, 0) ?? 0;
  const skillCount = skills?.filter((s) => hasSkill(s, agent.id)).length ?? 0;
  const banner = draft.banner;

  const save = async () => {
    setSaving(true);
    setProblem("");
    try {
      const patch = patchOf(draft, template);
      if (template && (agent.templateVersion ?? 0) < template.version) patch.templateVersion = template.version;
      await hubStore.request("PATCH", `/agents/${agent.id}`, patch);
      setShowChanges(false);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The changes did not save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pr-wrap">
      <div className="pr" role="dialog" aria-label={`${agent.name}'s profile`}>
        <header className="pr-head">
          <Banner className="pr-banner" banner={banner} seed={agent.id} cell={5} />
          <div className="pr-head-tools">
            {agent.role !== "chief" && (
              <button type="button" className="pr-glass" tabIndex={-1} onClick={() => setSharing(true)} title={`A link anyone can use to add a copy of ${agent.name} to their Polly`}>
                Share
              </button>
            )}
            <button type="button" className="pr-glass" tabIndex={-1} onClick={() => hubUi.closeProfile()}>
              Back to chat
            </button>
            <button type="button" className="pr-glass is-icon" tabIndex={-1} onClick={() => hubUi.closeProfile()} aria-label="Close the profile">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <div className="pr-id">
            <Face avatar={draft.appearance || avatarOf(agent)} size="xxl" banner={banner} seed={agent.id} alive />
            <div className="pr-id-text">
              <h2>{draft.name || agent.name}</h2>
              <div className="pr-id-line">
                {draft.title && <span className="pr-title">{draft.title}</span>}
                <span className="pr-state" data-state={agent.state}>
                  {STATE_LABEL[agent.state]}
                </span>
                {template && <span className="pr-made">Made by Polly</span>}
              </div>
            </div>
          </div>
          <nav className="pr-tabs" role="tablist">
            {SECTIONS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={section === id} tabIndex={-1} onClick={() => hubUi.setProfileSection(id)}>
                {label}
                {id === "memory" && memoryCount > 0 && <span>{memoryCount}</span>}
                {id === "skills" && skillCount > 0 && <span>{skillCount}</span>}
                {id === "schedules" && scheduleCount > 0 && <span>{scheduleCount}</span>}
                {id === "apps" && (appCount ?? 0) > 0 && <span>{appCount}</span>}
              </button>
            ))}
          </nav>
        </header>

        <main className="pr-body" data-section={section}>
          {section === "overview" && <Overview agent={agent} draft={draft} setDraft={setDraft} template={template} counts={{ apps: appCount ?? 0, schedules: scheduleCount, memory: memoryCount }} />}
          {section === "instructions" && <Instructions agent={agent} draft={draft} setDraft={setDraft} template={template} />}
          {section === "memory" && (
            <div className="pr-stack">
              <div className="pr-memory-switch" role="radiogroup">
                <button type="button" role="radio" aria-checked={memoryScope === "agent"} tabIndex={-1} onClick={() => setMemoryScope("agent")}>
                  {agent.name}'s memory
                </button>
                <button type="button" role="radio" aria-checked={memoryScope === "office"} tabIndex={-1} onClick={() => setMemoryScope("office")}>
                  Office memory <small>shared by everyone</small>
                </button>
              </div>
              {memoryScope === "agent" ? <MemoryView key="agent" scope={agent.id} owner={`${agent.name}'s`} names={names} /> : <MemoryView key="office" scope={OFFICE} owner="the office's" names={names} />}
            </div>
          )}
          {section === "skills" && (
            <div className="pr-stack">
              <SkillsLibrary agentId={agent.id} agentName={agent.name} />
            </div>
          )}
          {section === "apps" && <AppsSection agent={agent} template={template} onCount={setAppCount} />}
          {section === "schedules" && (
            <div className="pr-stack">
              <AgentSchedules agentId={agent.id} name={agent.name} templateId={agent.templateId} />
            </div>
          )}
          {section === "computer" && <ComputerSection agent={agent} draft={draft} setDraft={setDraft} template={template} />}
          {section === "setup" && <SetupSection agent={agent} />}
        </main>

        {sharing && <ShareSheet agentId={agent.id} name={agent.name} onClose={() => setSharing(false)} />}
        {changed.length > 0 && (
          <footer className="pr-save" role="status">
            <div className="pr-save-what">
              <button type="button" className="pr-save-count" tabIndex={-1} onClick={() => setShowChanges((v) => !v)} aria-expanded={showChanges}>
                {changed.length === 1 ? "1 change" : `${changed.length} changes`}
              </button>
              <span>{showChanges ? changed.join(", ") : "Not saved yet"}</span>
            </div>
            {problem && <span className="pr-problem">{problem}</span>}
            <button type="button" className="pr-btn" tabIndex={-1} disabled={saving} onClick={() => setDraft(base)}>
              Discard
            </button>
            <button type="button" className="pr-btn is-go" tabIndex={-1} disabled={saving || !draft.name.trim()} onClick={() => void save()}>
              {saving ? "Saving…" : "Save"}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
