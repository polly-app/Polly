// Teams in the sidebar's staff list, as group chats beside the one-to-one chats: a row with the
// team's faces, its name and the last thing said, unread posts or what waits on you. A team the
// Chief proposes sits at the top until you answer it. Opening one opens its chat in the tablet.

import { Face } from "../hub/Face";
import type { Agent } from "../hub/contract";
import { hubUi, useHubUi } from "../hub/hubUi";
import { useLooks } from "./look";
import { unread, useTeams } from "./teamsStore";
import { type Proposal, type Team, USER } from "./types";
import "./teams.css";

export type StaffEntry = { kind: "agent"; agent: Agent } | { kind: "team"; team: Team } | { kind: "proposal"; proposal: Proposal };

const TEAM_WORD: Partial<Record<Team["status"], string>> = { working: "Working", needs_you: "Asks you", paused: "Paused", stuck: "Stuck" };
const waits = (t: Team) => t.status === "needs_you" || t.status === "paused" || t.status === "stuck";

/**
 * The staff list's rows: proposals first, then people and teams together, whoever needs you
 * first, then whoever is working, then the latest chat. Every team is listed; people past
 * `shown` are a click away in People. With a search, the people and teams whose name matches.
 */
export function useStaffEntries(people: readonly Agent[], query: string, shown: number): { entries: StaffEntry[]; total: number; more: number } {
  const state = useTeams();
  const q = query.trim().toLowerCase();
  const teams = q ? state.teams.filter((t) => t.name.toLowerCase().includes(q)) : state.teams;
  const proposals = q ? [] : state.proposals;
  const rank = (e: StaffEntry): number => {
    if (e.kind === "proposal") return -1;
    if (e.kind === "team") return waits(e.team) ? 0 : e.team.status === "working" ? 1 : 2;
    return e.agent.state === "needs_you" || e.agent.state === "stuck" ? 0 : e.agent.state === "working" ? 1 : 2;
  };
  const recent = (e: StaffEntry): number => (e.kind === "team" ? e.team.lastAt || e.team.createdAt : e.kind === "agent" ? (e.agent.lastChatAt ?? 0) : e.proposal.createdAt);
  const all: StaffEntry[] = [...proposals.map((p) => ({ kind: "proposal" as const, proposal: p })), ...teams.map((t) => ({ kind: "team" as const, team: t })), ...people.map((a) => ({ kind: "agent" as const, agent: a }))];
  // Searching keeps the people's own match order; teams that match come first.
  const ordered = q ? all : [...all].sort((a, b) => rank(a) - rank(b) || recent(b) - recent(a));
  let agents = 0;
  const entries = q
    ? ordered
    : ordered.filter((e) => {
        if (e.kind !== "agent") return true;
        agents += 1;
        return agents <= shown;
      });
  return { entries, total: people.length + teams.length, more: q ? 0 : Math.max(0, people.length - shown) };
}

export function TeamStaffRow({ entry }: { entry: Exclude<StaffEntry, { kind: "agent" }> }) {
  const ui = useHubUi();
  const state = useTeams();
  const lookOf = useLooks();
  if (entry.kind === "proposal") {
    const p = entry.proposal;
    return (
      <button type="button" className="hub-staff-row tm-staff-row" aria-current={ui.chatTeamId === p.id || undefined} tabIndex={-1} onClick={() => hubUi.openTeam(p.id)} data-tip={`${p.name} · Proposed team`}>
        <span className="tm-staff-new" aria-hidden>
          <svg viewBox="0 0 20 20" width="15" height="15">
            <path d="M10 4.5v11M4.5 10h11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </span>
        <span className="hub-staff-who">
          <span className="hub-staff-name">{p.name}</span>
          <span className="hub-staff-title">New team · {p.members.length} people</span>
        </span>
        <span className="tm-staff-pill">Review</span>
      </button>
    );
  }
  const t = entry.team;
  const count = unread(state, t.id);
  const word = TEAM_WORD[t.status];
  const last = (state.posts[t.id] ?? []).at(-1);
  const who = last && last.kind !== "system" ? `${last.fromId === USER ? "You" : (t.people.find((p) => p.id === last.fromId)?.name ?? "Chief")}: ` : "";
  const said = last ? last.text.replace(/\s+/g, " ").trim() || filesWord(last.files?.length ?? 0) : "";
  const line = last ? who + said : t.goal;
  return (
    <button type="button" className="hub-staff-row tm-staff-row" aria-current={ui.chatTeamId === t.id || undefined} tabIndex={-1} onClick={() => hubUi.openTeam(t.id)} data-tip={word ? `${t.name} · ${word}` : t.name}>
      <span className="tm-staff-faces" aria-hidden>
        {t.people.slice(0, 2).map((p) => {
          const look = lookOf(p.id, p.name);
          return <Face key={p.id} avatar={look.avatar} banner={look.banner} seed={p.id} size="xs" />;
        })}
      </span>
      <span className="hub-staff-who">
        <span className="hub-staff-name">{t.name}</span>
        <span className="hub-staff-title">{line}</span>
      </span>
      {count > 0 ? <span className="tm-staff-count">{count > 99 ? "99+" : count}</span> : word && <span className="hub-staff-state tm-staff-word" data-status={t.status}>{word}</span>}
    </button>
  );
}

const filesWord = (n: number): string => (n === 1 ? "Sent a file" : n > 1 ? `Sent ${n} files` : "");
