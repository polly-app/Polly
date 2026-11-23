// Records of the team feature, as the backend sends them (backend/src/polly_backend/teams/models.py).
// Pure types: no React, Three.js or DOM imports.

export type MemberRole = "lead" | "member";
export type TeamStatus = "working" | "needs_you" | "stuck" | "delivered" | "kept";
export type TaskStatus = "todo" | "doing" | "blocked" | "done";
export type AgentState = "idle" | "working" | "needs_you" | "stuck" | "offline";
export type MessageKind = "goal" | "message" | "assignment" | "result" | "direct_notice" | "nudge" | "signoff";

/** Messages from or to the user carry this id instead of an agent id. */
export const USER = "user";
/** A team has one Lead and at most this many members. */
export const MAX_MEMBERS = 6;

/**
 * Where a person works: "" for the HQ, or the kind of a studio ("media-studio", "ui-studio")
 * whose tools the work needs. They sit on the team's floor in that studio's tower. The Lead
 * always works in the HQ.
 */
export type StudioPlace = string;

export type ProposedMember = { name: string; role: MemberRole; title: string; harness: string; instructions: string; studio?: StudioPlace };

export type Proposal = {
  id: string;
  goal: string;
  name: string;
  members: ProposedMember[];
  deliverables: string[];
  signoffs: string[];
  status: "pending" | "approved" | "rejected";
  teamId: string | null;
  createdAt: number;
};

export type ProposalEdit = Partial<Pick<Proposal, "goal" | "name" | "members" | "deliverables" | "signoffs">>;

export type TeamPerson = { id: string; name: string; role: MemberRole; title: string; studio?: StudioPlace };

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
  deliverables: string[];
  signoffs: string[];
  status: TeamStatus;
  /** 1 for the first goal, 2 after a follow-up. Tasks belong to a round. */
  round: number;
  summary: string;
  result: string;
  createdAt: number;
};

export type Task = {
  id: string;
  teamId: string;
  round: number;
  title: string;
  detail: string;
  ownerId: string;
  status: TaskStatus;
  note: string;
  result: string;
  updatedAt: number;
};

export type TeamMessage = { id: string; teamId: string; fromId: string; toId: string; kind: MessageKind; text: string; at: number };

/** The user's answers to a sign-off, as the agent engine names them for its own approvals. */
export const ALLOW = "allow";
export const DENY = "deny";

/** A question for the user (the contract's approval). */
export type Signoff = { id: string; teamId: string; agentId: string; title: string; detail: string; decision: string | null };

export type Snapshot = { proposals: Proposal[]; teams: Team[]; tasks: Task[]; messages: TeamMessage[]; signoffs: Signoff[] };

/** The part of the shared agent record this feature reads. */
export type AgentLite = { id: string; name?: string; teamId?: string | null; state: AgentState; currentTask: string };

/** The `/ws` events this feature reads. Anything else is ignored. */
export type TeamEvent =
  | { type: "team.proposed" | "team.proposal_updated" | "team.proposal_rejected"; proposal: Proposal }
  | { type: "team.created" | "team.updated" | "team.delivered" | "team.dismissed"; team: Team }
  | { type: "team.message"; message: TeamMessage }
  | { type: "task.created" | "task.updated"; task: Task }
  | { type: "approval.requested"; approval: Signoff }
  | { type: "approval.resolved"; id: string; agentId?: string; decision: string }
  | { type: "agent.created" | "agent.updated"; agent: AgentLite }
  | { type: "agent.removed"; id: string }
  /** Sent once on connection by the agent engine: every agent, so no extra request is needed. */
  | { type: "hello"; agents?: AgentLite[] };
