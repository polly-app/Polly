// A team the Chief of Staff proposes, as a card: who is on it and what each does, the apps each
// needs (click one to leave it out), the routine if the work truly needs one, and Approve. It
// shows in the Chief's chat where the Chief proposed it, and in the Teams tab while it waits.
// Once answered, the card says so and opens the team's chat.

import { useState } from "react";
import { AppIcon } from "../apps/appIcons";
import { Face } from "../hub/Face";
import { teamsApi } from "./connect";
import { sayTiming, useAppNames, useLooks } from "./look";
import { useTeams } from "./teamsStore";
import { hubUi } from "../hub/hubUi";
import type { Proposal, ProposedMember } from "./types";

/** What the chat keeps of the card, for when the proposal is no longer waiting. */
export type ProposalCardData = {
  type: "team_proposal";
  title: string;
  note: string;
  proposalId: string;
  status?: "pending" | "approved" | "declined";
  teamId?: string | null;
  people?: { name: string; role: string; title: string }[];
};

export function TeamProposalCard({ card }: { card: ProposalCardData }) {
  const { proposals, teams } = useTeams();
  const proposal = proposals.find((p) => p.id === card.proposalId) ?? null;
  if (proposal) return <ProposalView proposal={proposal} />;
  const team = card.teamId ? teams.find((t) => t.id === card.teamId) : null;
  return (
    <section className="tp-card" data-done="">
      <header className="tp-head">
        <span className="tp-label">Team proposal</span>
        <h3 className="tp-name">{team?.name ?? card.title}</h3>
      </header>
      {card.people && card.people.length > 0 && (
        <p className="tp-who">
          {card.people.map((p) => p.name).join(", ")}
        </p>
      )}
      <footer className="tp-foot">
        <span className="tp-said">{card.status === "approved" ? (team ? "Approved. The team is working in its chat." : "Approved. The team was later let go.") : card.status === "declined" ? "Declined." : "No longer waiting."}</span>
        {team && (
          <button type="button" className="tp-btn" data-kind="primary" tabIndex={-1} onClick={() => hubUi.openTeam(team.id)}>
            Open team chat
          </button>
        )}
      </footer>
    </section>
  );
}

/** `onMade`: the team's id once it is approved (the card in the Chief's chat opens it itself). */
export function ProposalView({ proposal, onMade }: { proposal: Proposal; onMade?: (teamId: string) => void }) {
  const lookOf = useLooks();
  const appOf = useAppNames();
  const [busy, setBusy] = useState<"" | "approve" | "decline" | "save">("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<{ name: string; members: ProposedMember[] }>({ name: proposal.name, members: proposal.members });
  const api = teamsApi();

  const run = async (kind: typeof busy, work: () => Promise<unknown>) => {
    setBusy(kind);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work. Try again.");
    } finally {
      setBusy("");
    }
  };
  const members = editing ? draft.members : proposal.members;
  const toggleApp = (index: number, slug: string) => {
    if (!api) return;
    const next = proposal.members.map((m, i) => (i !== index ? m : { ...m, apps: m.apps.includes(slug) ? m.apps.filter((a) => a !== slug) : [...m.apps, slug] }));
    void run("save", () => api.editProposal(proposal.id, { members: next }));
  };
  // Apps the Chief suggested, kept on the card even when left out, so they can be put back.
  const [suggested] = useState(() => proposal.members.map((m) => m.apps));
  const lead = proposal.members.find((m) => m.role === "lead");
  const routineFor = proposal.routine ? (proposal.routine.who.length ? proposal.routine.who.join(", ") : (lead?.name ?? "the Lead")) : "";

  return (
    <section className="tp-card" aria-label={`Team proposal: ${proposal.name}`}>
      <header className="tp-head">
        <span className="tp-label">Team proposal</span>
        {editing ? (
          <input className="tp-input tp-name-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-label="Team name" />
        ) : (
          <h3 className="tp-name">{proposal.name}</h3>
        )}
        <p className="tp-goal">{proposal.goal}</p>
      </header>
      <ul className="tp-people">
        {members.map((m, i) => {
          const look = lookOf(`proposal-${proposal.id}-${i}`, m.name);
          const apps = [...new Set([...(suggested[i] ?? []), ...m.apps])];
          return (
            <li key={i} className="tp-person">
              <Face avatar={look.avatar} banner={look.banner} seed={m.name} size="sm" />
              <div className="tp-person-text">
                {editing ? (
                  <div className="tp-edit-row">
                    <input className="tp-input" value={m.name} onChange={(e) => setDraft({ ...draft, members: draft.members.map((x, k) => (k === i ? { ...x, name: e.target.value.replace(/\s/g, "") } : x)) })} aria-label="Name" />
                    <input className="tp-input" value={m.title} onChange={(e) => setDraft({ ...draft, members: draft.members.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)) })} aria-label="Title" placeholder="Title" />
                  </div>
                ) : (
                  <span className="tp-person-head">
                    <b>{m.name}</b>
                    {m.role === "lead" && <span className="tp-tag">Lead</span>}
                    <span className="tp-title">{m.title}</span>
                  </span>
                )}
                {editing ? (
                  <input className="tp-input tp-about-input" value={m.about} onChange={(e) => setDraft({ ...draft, members: draft.members.map((x, k) => (k === i ? { ...x, about: e.target.value } : x)) })} aria-label="What they do" placeholder="What they do" />
                ) : (
                  m.about && <span className="tp-about">{m.about}</span>
                )}
                {apps.length > 0 && !editing && (
                  <span className="tp-apps">
                    {apps.map((slug) => {
                      const app = appOf(slug);
                      const on = m.apps.includes(slug);
                      return (
                        <button
                          key={slug}
                          type="button"
                          className="tp-app"
                          data-off={!on || undefined}
                          tabIndex={-1}
                          disabled={busy !== ""}
                          title={on ? `${m.name} gets ${app.name}. Click to leave it out.` : `Left out. Click to give ${m.name} ${app.name}.`}
                          onClick={() => toggleApp(i, slug)}
                        >
                          <AppIcon slug={slug} name={app.name} size="xs" />
                          {app.name}
                          {on && app.linked === false && <span className="tp-app-note">not connected</span>}
                        </button>
                      );
                    })}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {proposal.routine && (
        <div className="tp-routine">
          <ClockGlyph />
          <span>
            <b>Routine: {proposal.routine.name}</b>
            <span className="tp-routine-when">
              {sayTiming(proposal.routine.timing)}, for {routineFor}
            </span>
          </span>
          {api && (
            <button type="button" className="tp-link" tabIndex={-1} disabled={busy !== ""} onClick={() => void run("save", () => api.editProposal(proposal.id, { routine: null }))}>
              Remove
            </button>
          )}
        </div>
      )}
      {error && <p className="tp-error">{error}</p>}
      <footer className="tp-foot">
        {editing ? (
          <>
            <button type="button" className="tp-btn" tabIndex={-1} onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="tp-btn"
              data-kind="primary"
              tabIndex={-1}
              disabled={busy !== "" || !api}
              onClick={() =>
                void run("save", async () => {
                  await api!.editProposal(proposal.id, { name: draft.name.trim(), members: draft.members });
                  setEditing(false);
                })
              }
            >
              {busy === "save" ? "Saving…" : "Save"}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="tp-btn" data-kind="quiet" tabIndex={-1} disabled={busy !== "" || !api} onClick={() => void run("decline", () => api!.reject(proposal.id))}>
              {busy === "decline" ? "Declining…" : "Decline"}
            </button>
            <button
              type="button"
              className="tp-btn"
              tabIndex={-1}
              disabled={busy !== ""}
              onClick={() => {
                setDraft({ name: proposal.name, members: proposal.members });
                setEditing(true);
              }}
            >
              Edit
            </button>
            <button
              type="button"
              className="tp-btn"
              data-kind="primary"
              tabIndex={-1}
              disabled={busy !== "" || !api}
              onClick={() =>
                void run("approve", async () => {
                  const team = await api!.approve(proposal.id);
                  if (onMade) onMade(team.id);
                  else hubUi.openTeam(team.id);
                })
              }
            >
              {busy === "approve" ? "Making the team…" : "Approve team"}
            </button>
          </>
        )}
      </footer>
    </section>
  );
}

function ClockGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}
