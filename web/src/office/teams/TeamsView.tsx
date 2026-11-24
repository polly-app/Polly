// The flat Teams view: draft a team for a goal, answer proposals (edit, approve, reject), follow
// each team's task board and activity, answer its sign-offs, read the hand-over, and keep or
// dismiss the team. One component with no props, so another screen (the user's tablet) can mount
// it as its Teams tab. Everything a team needs from the user can be done here.

import { type FormEvent, useEffect, useState } from "react";
import { spaceUi } from "../spaces/spaceUi";
import { connectTeams, teamsApi } from "./connect";
import { boardColumns } from "./boardRows";
import { teamPlaces, useStudioChoices } from "./studioChoices";
import { boardTasks, nameOf, type TeamsState, useTeams } from "./teamsStore";
import { ALLOW, DENY, MAX_MEMBERS, type Proposal, type ProposedMember, type Team, type TeamStatus } from "./types";
import "../ui/puffy.css";
import "./teams.css";

const STATUS_LABEL: Record<TeamStatus, string> = { working: "Working", needs_you: "Needs you", stuck: "Stuck", delivered: "Delivered", kept: "Kept" };

const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

/** Runs an api call and reports a failure as a sentence. */
function useAction() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, run };
}

function GoalBox() {
  const [goal, setGoal] = useState("");
  const { error, busy, run } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!goal.trim()) return;
    void run(async () => {
      await teamsApi()?.propose(goal.trim());
      setGoal("");
    });
  };
  return (
    <form className="teams-goal" onSubmit={submit}>
      <label htmlFor="teams-goal-input">Start a team for a goal</label>
      <textarea id="teams-goal-input" rows={2} value={goal} placeholder="For example: research three competitors, write a comparison page and review it" onChange={(e) => setGoal(e.target.value)} />
      <button type="submit" className="teams-btn teams-btn-main" disabled={busy || !goal.trim()}>
        Draft a team
      </button>
      {error && <p className="teams-error">{error}</p>}
    </form>
  );
}

function ProposalCard({ proposal }: { proposal: Proposal }) {
  const [draft, setDraft] = useState(proposal);
  const [dirty, setDirty] = useState(false);
  const { error, busy, run } = useAction();
  const studios = useStudioChoices();
  // A proposal changed elsewhere (the Chief edited it) replaces the form, unless the user is mid-edit.
  useEffect(() => {
    if (!dirty) setDraft(proposal);
  }, [proposal, dirty]);

  const change = (patch: Partial<Proposal>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };
  const changeMember = (i: number, patch: Partial<ProposedMember>) => change({ members: draft.members.map((m, k) => (k === i ? { ...m, ...patch } : m)) });
  const members = draft.members.filter((m) => m.role === "member").length;
  const edit = { name: draft.name, goal: draft.goal, members: draft.members, deliverables: draft.deliverables, signoffs: draft.signoffs };
  const save = async () => {
    if (dirty) await teamsApi()?.editProposal(proposal.id, edit);
    setDirty(false);
  };

  return (
    <article className="teams-card teams-proposal" aria-label={`Proposal: ${draft.name}`}>
      <header className="teams-card-head">
        <span className="teams-chip" data-status="proposal">
          Proposal
        </span>
        <input className="teams-input teams-name" aria-label="Team name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
      </header>
      <p className="teams-goal-text">{draft.goal}</p>

      <h4>Who is on it</h4>
      <ul className="teams-people-edit">
        {draft.members.map((m, i) => (
          <li key={i}>
            <input className="teams-input" aria-label="Name" value={m.name} onChange={(e) => changeMember(i, { name: e.target.value })} />
            <input className="teams-input" aria-label="What they do" value={m.title} placeholder="What they do" onChange={(e) => changeMember(i, { title: e.target.value })} />
            <select className="teams-input" aria-label="Role" value={m.role} onChange={(e) => changeMember(i, e.target.value === "lead" ? { role: "lead", studio: "" } : { role: "member" })}>
              <option value="lead">Lead</option>
              <option value="member">Member</option>
            </select>
            {/* Where they work: the Lead runs the team from the HQ; a member whose work needs a studio's tools sits there. */}
            <select
              className="teams-input"
              aria-label={`Where ${m.name || "they"} works`}
              value={m.role === "lead" ? "" : (m.studio ?? "")}
              disabled={m.role === "lead"}
              title={m.role === "lead" ? "The Lead works in the HQ, or in the studio when the whole team does" : undefined}
              onChange={(e) => changeMember(i, { studio: e.target.value })}
            >
              <option value="">HQ</option>
              {studios.map((st) => (
                <option key={st.kindId} value={st.kindId}>
                  {st.name}
                </option>
              ))}
              {m.studio && !studios.some((st) => st.kindId === m.studio) && <option value={m.studio}>A studio not in the office</option>}
            </select>
            <button type="button" className="teams-btn teams-btn-quiet" aria-label={`Remove ${m.name}`} onClick={() => change({ members: draft.members.filter((_, k) => k !== i) })}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      {members < MAX_MEMBERS && (
        <button type="button" className="teams-btn teams-btn-quiet" onClick={() => change({ members: [...draft.members, { name: "", role: "member", title: "", harness: draft.members[0]?.harness ?? "claude-code", instructions: "" }] })}>
          Add a member
        </button>
      )}

      <div className="teams-two">
        <label>
          What will be delivered (one per line)
          <textarea rows={4} value={draft.deliverables.join("\n")} onChange={(e) => change({ deliverables: lines(e.target.value) })} />
        </label>
        <label>
          Needs your sign-off (one per line)
          <textarea rows={4} value={draft.signoffs.join("\n")} placeholder="Nothing: the team will not stop to ask" onChange={(e) => change({ signoffs: lines(e.target.value) })} />
        </label>
      </div>

      {error && <p className="teams-error">{error}</p>}
      <footer className="teams-actions">
        <button type="button" className="teams-btn teams-btn-main" disabled={busy} onClick={() => void run(async () => (await save(), await teamsApi()?.approve(proposal.id)))}>
          Approve and start
        </button>
        {dirty && (
          <button type="button" className="teams-btn" disabled={busy} onClick={() => void run(save)}>
            Save changes
          </button>
        )}
        <button type="button" className="teams-btn teams-btn-quiet" disabled={busy} onClick={() => void run(async () => teamsApi()?.reject(proposal.id))}>
          Reject
        </button>
      </footer>
    </article>
  );
}

function TeamCard({ team, state }: { team: Team; state: TeamsState }) {
  const { error, busy, run } = useAction();
  const [confirming, setConfirming] = useState(false);
  const [talkTo, setTalkTo] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [followUp, setFollowUp] = useState("");
  const columns = boardColumns(team, boardTasks(state, team));
  const signoffs = state.signoffs.filter((s) => s.teamId === team.id);
  const activity = state.messages.filter((m) => m.teamId === team.id).slice(-6).reverse();
  const done = team.status === "delivered" || team.status === "kept";
  const studios = useStudioChoices();
  const studioName = (kindId: string | undefined) => studios.find((st) => st.kindId === kindId)?.name ?? "";

  return (
    <article className="teams-card" aria-label={`Team: ${team.name}`}>
      <header className="teams-card-head">
        <span className="teams-chip" data-status={team.status}>
          {STATUS_LABEL[team.status]}
        </span>
        <h3>{team.name}</h3>
        <span className="teams-floor">{teamPlaces(team, studios)}</span>
        <button type="button" className="teams-btn teams-btn-quiet teams-space-btn" onClick={() => spaceUi.open(team.id)} title="The page the team keeps together">
          Space
        </button>
      </header>
      <p className="teams-goal-text">{team.goal}</p>

      {signoffs.map((s) => (
        <div key={s.id} className="teams-signoff" role="group" aria-label="Sign-off">
          <strong>{nameOf(team, s.agentId)} asks for your sign-off</strong>
          <p>{s.title}</p>
          {s.detail && <p className="teams-dim">{s.detail}</p>}
          <div className="teams-actions">
            <button type="button" className="teams-btn teams-btn-main" disabled={busy} onClick={() => void run(async () => teamsApi()?.decide(s.id, ALLOW))}>
              Approve
            </button>
            <button type="button" className="teams-btn" disabled={busy} onClick={() => void run(async () => teamsApi()?.decide(s.id, DENY))}>
              Reject
            </button>
          </div>
        </div>
      ))}

      {done && (
        <section className="teams-handover" aria-label="Hand-over">
          <h4>Hand-over</h4>
          <p>{team.summary}</p>
          <pre>{team.result}</pre>
        </section>
      )}

      <ul className="teams-people">
        {team.people.map((p) => {
          const agent = state.agents[p.id];
          return (
            <li key={p.id} data-state={agent?.state ?? "idle"}>
              <span className="teams-dot" aria-hidden />
              <span className="teams-person">
                {p.name}
                <span className="teams-dim">
                  {" "}
                  · {p.role === "lead" ? "Lead" : p.title || "Member"}
                  {studioName(p.studio) ? ` · ${studioName(p.studio)}` : ""}
                </span>
              </span>
              <span className="teams-dim teams-doing">{agent?.state === "working" ? agent.currentTask || "Working" : agent?.state === "needs_you" ? "Waiting for you" : agent?.state === "stuck" ? "Stuck" : agent?.state === "offline" ? "Offline" : ""}</span>
              <button type="button" className="teams-btn teams-btn-quiet" onClick={() => setTalkTo(talkTo === p.id ? null : p.id)}>
                Message
              </button>
            </li>
          );
        })}
      </ul>
      {talkTo && (
        <form
          className="teams-talk"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            void run(async () => {
              await teamsApi()?.messageAgent(talkTo, text.trim());
              setText("");
              setTalkTo(null);
            });
          }}
        >
          <input className="teams-input" autoFocus aria-label={`Message to ${nameOf(team, talkTo)}`} placeholder={`Message ${nameOf(team, talkTo)}${talkTo === team.leadId ? "" : " (the Lead is told)"}`} value={text} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="teams-btn" disabled={busy || !text.trim()}>
            Send
          </button>
        </form>
      )}

      <div className="teams-board" role="group" aria-label="Task board">
        {columns.map((col) => (
          <section key={col.key} data-column={col.key}>
            <h4>
              {col.label} <span className="teams-dim">{col.cards.length}</span>
            </h4>
            {col.cards.length === 0 && <p className="teams-dim teams-empty">Nothing</p>}
            {col.cards.map((card) => (
              <div key={card.id} className="teams-task" data-status={card.status} title={card.result || card.note || undefined}>
                <span>{card.title}</span>
                <span className="teams-dim">
                  {card.owner}
                  {card.status === "blocked" ? " · blocked" : ""}
                </span>
              </div>
            ))}
          </section>
        ))}
      </div>

      {activity.length > 0 && (
        <section className="teams-activity" aria-label="Activity">
          <h4>Activity</h4>
          <ul>
            {activity.map((m) => (
              <li key={m.id} data-kind={m.kind}>
                <span className="teams-dim">
                  {m.kind === "nudge" ? "Polly" : nameOf(team, m.fromId)} → {nameOf(team, m.toId)}
                  {m.kind === "direct_notice" ? " (the Lead was told)" : ""}
                </span>{" "}
                {m.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      {done && (
        <form
          className="teams-talk"
          onSubmit={(e) => {
            e.preventDefault();
            if (!followUp.trim()) return;
            void run(async () => {
              await teamsApi()?.addGoal(team.id, followUp.trim());
              setFollowUp("");
            });
          }}
        >
          <input className="teams-input" aria-label="Next goal for this team" placeholder="Give this team its next goal" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          <button type="submit" className="teams-btn" disabled={busy || !followUp.trim()}>
            Start
          </button>
        </form>
      )}

      {error && <p className="teams-error">{error}</p>}
      <footer className="teams-actions">
        {team.status === "delivered" && (
          <button type="button" className="teams-btn teams-btn-main" disabled={busy} onClick={() => void run(async () => teamsApi()?.keep(team.id))}>
            Keep the team
          </button>
        )}
        {confirming ? (
          <>
            <span className="teams-dim">{done ? "Dismiss the team and free its floor?" : "It is still working. Stop it and dismiss the team?"}</span>
            <button type="button" className="teams-btn teams-btn-danger" disabled={busy} onClick={() => void run(async () => teamsApi()?.dismiss(team.id))}>
              Yes, dismiss
            </button>
            <button type="button" className="teams-btn teams-btn-quiet" onClick={() => setConfirming(false)}>
              No
            </button>
          </>
        ) : (
          <button type="button" className="teams-btn teams-btn-quiet" onClick={() => setConfirming(true)}>
            Dismiss the team
          </button>
        )}
      </footer>
    </article>
  );
}

export function TeamsView() {
  const state = useTeams();
  useEffect(() => void connectTeams(), []);
  const order: TeamStatus[] = ["needs_you", "stuck", "delivered", "working", "kept"];
  const teams = [...state.teams].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.floor - b.floor);
  return (
    <div className="teams-view pf">
      {state.source === "fake" && <p className="teams-note">Demo: no backend is running, so these teams are played by the page.</p>}
      <GoalBox />
      {state.proposals.map((p) => (
        <ProposalCard key={p.id} proposal={p} />
      ))}
      {teams.map((t) => (
        <TeamCard key={t.id} team={t} state={state} />
      ))}
      {state.source !== "connecting" && state.proposals.length === 0 && teams.length === 0 && <p className="teams-dim teams-none">No teams yet. Give a goal above and a team is drafted for it.</p>}
    </div>
  );
}
