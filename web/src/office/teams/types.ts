// Records of the team feature, as the backend sends them (backend/src/polly_backend/teams/models.py).
// A team is a group chat: a Lead and members who tag each other with @Name, with at most one
// routine and one shared space. Pure types: no React, Three.js or DOM imports.

import type { FileRef } from "../agents/types";

export type MemberRole = "lead" | "member";
/** quiet: nobody works. working: someone does. needs_you: someone asked you (@You). paused: the
 *  agents talked a long while without you. stuck: an agent could not run. */
export type TeamStatus = "quiet" | "working" | "needs_you" | "paused" | "stuck";
export type AgentState = "idle" | "working" | "needs_you" | "stuck" | "offline";
export type PostKind = "message" | "system" | "routine" | "report";

/** Posts by the user, and tags of the user, carry this id instead of an agent id. */
export const USER = "user";
export const POLLY = "polly";
export const ROUTINE = "routine";
/** A team has one Lead and at most this many members. */
export const MAX_MEMBERS = 6;

/**
 * Where a person works: "" for the HQ, or the kind of a studio ("media-studio", "ui-studio")
 * whose tools the work needs. They sit on the team's floor in that studio's tower.
 */
export type StudioPlace = string;

export type Timing = { every: "minutes" | "hours" | "day" | "weekdays" | "week" | "month"; interval?: number; at?: string | null; days?: number[]; dayOfMonth?: number | null };

export type RoutineDraft = { name: string; message: string; timing: Timing; who: string[] };

export type ProposedMember = { name: string; role: MemberRole; title: string; about: string; harness: string; instructions: string; studio?: StudioPlace; apps: string[] };

export type Proposal = {
  id: string;
  goal: string;
  name: string;
  members: ProposedMember[];
  routine: RoutineDraft | null;
  status: "pending" | "approved" | "rejected";
  teamId: string | null;
  createdAt: number;
};

export type ProposalEdit = { goal?: string; name?: string; members?: ProposedMember[]; routine?: RoutineDraft | null };

export type TeamPerson = { id: string; name: string; role: MemberRole; title: string; about?: string; studio?: StudioPlace; apps?: string[] };

export type TeamRoutine = { name: string; message: string; timing: Timing; who: string[]; enabled: boolean; nextRunAt: number | null; lastRunAt: number | null; when: string };

export type Team = {
  id: string;
  name: string;
  goal: string;
  /** The office level the team has to itself. */
  floor: number;
  leadId: string;
  memberIds: string[];
  /** The Lead first. Those in the HQ sit at its desks in this order; studio people in their tower. */
  people: TeamPerson[];
  status: TeamStatus;
  routine: TeamRoutine | null;
  /** The Lead's last report to the Chief of Staff. */
  summary: string;
  createdAt: number;
  lastAt: number;
};

export type Post = {
  id: string;
  teamId: string;
  /** An agent id, USER, POLLY or ROUTINE. */
  fromId: string;
  kind: PostKind;
  text: string;
  /** Agent ids the post tags, and USER when it asks you. */
  mentions: string[];
  at: number;
  /** Files you attached. */
  files?: FileRef[];
};

export type Snapshot = { proposals: Proposal[]; teams: Team[]; posts: Post[] };

/** The part of the shared agent record this feature reads. */
export type AgentLite = { id: string; name?: string; teamId?: string | null; state: AgentState; currentTask: string };

/** The `/ws` events this feature reads. Anything else is ignored. */
export type TeamEvent =
  | { type: "team.proposed" | "team.proposal_updated" | "team.proposal_rejected"; proposal: Proposal }
  | { type: "team.created" | "team.updated" | "team.dismissed"; team: Team }
  | { type: "team.post"; post: Post }
  | { type: "agent.created" | "agent.updated"; agent: AgentLite }
  | { type: "agent.removed"; id: string }
  /** Sent once on connection by the agent engine: every agent, so no extra request is needed. */
  | { type: "hello"; agents?: AgentLite[] };
