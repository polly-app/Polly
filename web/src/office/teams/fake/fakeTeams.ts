// A team backend that lives in the page, for a plain browser with no backend running: it drafts a
// proposal from a goal and plays an approved team through its whole life with timers (the Lead
// hands out tasks, members finish them, the Lead delivers). It sends the same events as the real
// backend, so everything downstream is the real code. Nothing here calls a model.
//
// The real rules live in backend/src/polly_backend/teams; this is a short imitation of them.

import { lowestFreeOffice } from "../../interior/officeLevels";
import type { TeamsApi } from "../api";
import { ALLOW, MAX_MEMBERS, type MessageKind, type Proposal, type ProposalEdit, type Signoff, type Snapshot, type Task, type Team, type TeamEvent, type TeamMessage, USER } from "../types";
import { createFakeAgents } from "./fakeAgents";

const ROLES: [string, string[]][] = [
  ["Researcher", ["research", "find", "compare", "analy", "study"]],
  ["Designer", ["design", "landing", "brand", "logo", "layout"]],
  ["Engineer", ["build", "code", "implement", "app", "fix", "site", "page"]],
  ["Writer", ["write", "copy", "blog", "docs", "content", "email", "draft"]],
  ["Marketer", ["market", "launch", "campaign", "social", "announce"]],
  ["Analyst", ["data", "metric", "report", "budget"]],
  ["Reviewer", ["test", "verify", "review", "check", "audit"]],
];
const RISKY: [RegExp, string][] = [
  [/\b(publish|post|announce|release|launch)/i, "Before anything is published"],
  [/\b(send|email|mail)/i, "Before anything is sent to other people"],
  [/\b(spend|pay|buy)/i, "Before any money is spent"],
];
const LEADS = ["Mira", "Jonas", "Priya", "Elan", "Sofia", "Kofi"];
const MEMBERS = ["Theo", "Nia", "Omar", "Lena", "Jude", "Iris", "Milo", "Zara", "Remy", "Tess", "Arlo", "Wren"];
const STOP = new Set("a an the and or for to of in on with our my your we it this that new then please one two three all".split(" "));

export type FakeOptions = {
  /** Milliseconds of one fake step. */
  step?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  /** The lowest level a team may take (level 1 is the Open office). There is no last one. */
  firstLevel?: number;
};

export function createFakeTeams(options: FakeOptions = {}): TeamsApi {
  const step = options.step ?? 1400;
  const later = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const firstLevel = options.firstLevel ?? 2;
  const listeners = new Set<(event: TeamEvent) => void>();
  const emit = (event: TeamEvent) => listeners.forEach((l) => l(event));
  const agents = createFakeAgents((e) => emit(e as TeamEvent));

  let proposals: Proposal[] = [];
  let teams: Team[] = [];
  let tasks: Task[] = [];
  let messages: TeamMessage[] = [];
  let signoffs: Signoff[] = [];
  let seq = 1;
  const id = (prefix: string) => `fake-${prefix}-${seq++}`;
  const fail = (text: string): never => {
    throw new Error(text);
  };

  const team = (teamId: string) => teams.find((t) => t.id === teamId);
  const setTeam = (next: Team, type: "team.updated" | "team.delivered" = "team.updated") => {
    teams = teams.map((t) => (t.id === next.id ? next : t));
    emit({ type, team: next });
  };
  const setTask = (next: Task) => {
    tasks = tasks.map((t) => (t.id === next.id ? next : t));
    emit({ type: "task.updated", task: next });
  };
  const say = (t: Team, fromId: string, toId: string, kind: MessageKind, text: string) => {
    const message: TeamMessage = { id: id("msg"), teamId: t.id, fromId, toId, kind, text, at: Date.now() / 1000 };
    messages = [...messages, message];
    emit({ type: "team.message", message });
  };

  function draft(goal: string): Proposal {
    const low = goal.toLowerCase();
    const words = (goal.match(/[A-Za-z][A-Za-z0-9'-]*/g) ?? []).filter((w) => !STOP.has(w.toLowerCase())).slice(0, 2);
    const titles = ROLES.filter(([, keys]) => keys.some((k) => low.includes(k))).map(([title]) => title);
    for (const extra of ["Researcher", "Builder", "Reviewer"]) if (titles.length < 2 && !titles.includes(extra)) titles.push(extra);
    const taken = new Set([...agents.list().map((a) => a.name), ...proposals.flatMap((p) => p.members.map((m) => m.name))]);
    const free = (pool: string[]) => pool.filter((n) => !taken.has(n)).concat(pool.map((n) => `${n} ${taken.size}`));
    const lead = free(LEADS)[0];
    const pool = free(MEMBERS);
    const parts = goal.split(/,|;|\band\b|\bthen\b/).map((p) => p.trim().replace(/\.$/, "")).filter((p) => p.length > 3);
    return {
      id: id("proposal"),
      goal,
      name: words.length ? `${words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ")} Team` : "New Team",
      members: [
        { name: lead, role: "lead", title: "Team Lead", harness: "claude-code", instructions: "" },
        ...titles.slice(0, MAX_MEMBERS).map((title, i) => ({ name: pool[i], role: "member" as const, title, harness: "claude-code", instructions: "" })),
      ],
      deliverables: [...(parts.length > 1 ? parts.slice(0, 5).map((p) => p[0].toUpperCase() + p.slice(1)) : [goal]), "A short summary of what was done"],
      signoffs: RISKY.filter(([re]) => re.test(goal)).map(([, text]) => text),
      status: "pending",
      teamId: null,
      createdAt: Date.now() / 1000,
    };
  }

  function problems(p: Proposal): string[] {
    const out: string[] = [];
    const others = p.members.filter((m) => m.role === "member").length;
    if (!p.goal.trim()) out.push("The goal is empty.");
    if (!p.name.trim()) out.push("The team needs a name.");
    if (p.members.filter((m) => m.role === "lead").length !== 1) out.push("A team has exactly one Lead.");
    if (others < 1) out.push("A team needs at least one member besides the Lead.");
    if (others > MAX_MEMBERS) out.push(`A team has at most ${MAX_MEMBERS} members besides the Lead.`);
    if (p.members.some((m) => !m.name.trim())) out.push("Everyone on the team needs a name.");
    if (p.members.some((m) => m.role === "lead" && m.studio)) out.push("The Lead works in the HQ, not in a studio.");
    return out;
  }

  /** The Lead splits the goal; each member works and reports; the Lead delivers. */
  function run(teamId: string) {
    const start = team(teamId);
    if (!start) return;
    const round = start.round;
    const live = () => {
      const t = team(teamId);
      return t && t.round === round && t.status !== "delivered" && t.status !== "kept" ? t : undefined;
    };
    const members = start.people.filter((p) => p.role === "member");
    const pieces = start.deliverables.filter((d) => !d.includes("summary of what was done"));
    agents.setState(start.leadId, "working", "Planning the work");

    members.forEach((member, i) => {
      const piece = pieces[i % Math.max(pieces.length, 1)] ?? start.goal;
      const title = (pieces.length < members.length ? `${member.title}: ${piece}` : piece).slice(0, 90);
      const taskId = id("task");
      later(() => {
        const t = live();
        if (!t) return;
        const task: Task = { id: taskId, teamId, round, title, detail: `Part of: ${t.goal}`, ownerId: member.id, status: "todo", note: "", result: "", updatedAt: Date.now() / 1000 };
        tasks = [...tasks, task];
        emit({ type: "task.created", task });
        say(t, t.leadId, member.id, "assignment", `Assigned: ${title}`);
        if (i === members.length - 1) agents.setState(t.leadId, "idle");
      }, step * (1 + i * 0.4));
      later(() => {
        const task = tasks.find((x) => x.id === taskId);
        if (!live() || !task) return;
        setTask({ ...task, status: "doing", updatedAt: Date.now() / 1000 });
        agents.setState(member.id, "working", title);
      }, step * (2.2 + i * 0.6));
      later(() => {
        const t = live();
        const task = tasks.find((x) => x.id === taskId);
        if (!t || !task) return;
        setTask({ ...task, status: "done", result: `(Demo) Finished "${title}".`, updatedAt: Date.now() / 1000 });
        agents.setState(member.id, "idle");
        say(t, member.id, t.leadId, "result", `Done: ${title}`);
        if (tasks.filter((x) => x.teamId === teamId && x.round === round).every((x) => x.status === "done")) later(() => finish(teamId, round), step);
      }, step * (4.5 + i * 1.3));
    });
  }

  function finish(teamId: string, round: number) {
    const t = team(teamId);
    if (!t || t.round !== round || t.status === "delivered" || t.status === "kept") return;
    const asked = signoffs.some((s) => s.teamId === teamId) || messages.some((m) => m.teamId === teamId && m.kind === "signoff" && m.fromId === USER);
    if (t.signoffs.length > 0 && !asked) {
      const signoff: Signoff = { id: id("signoff"), teamId, agentId: t.leadId, title: t.signoffs[0], detail: "All tasks are done and checked.", decision: null };
      signoffs = [...signoffs, signoff];
      agents.setState(t.leadId, "needs_you", "Waiting for your sign-off");
      setTeam({ ...t, status: "needs_you" });
      say(t, t.leadId, USER, "signoff", signoff.title);
      emit({ type: "approval.requested", approval: signoff });
      return;
    }
    const done = tasks.filter((x) => x.teamId === teamId && x.round === round);
    const delivered: Team = {
      ...t,
      status: "delivered",
      summary: `${done.length} tasks done by ${t.memberIds.length} people for: ${t.goal}`,
      result: `What the team produced:\n${done.map((x) => `- ${x.title}: ${x.result}`).join("\n")}`,
    };
    agents.setState(t.leadId, "idle");
    setTeam(delivered);
    emit({ type: "team.delivered", team: delivered });
    say(delivered, t.leadId, USER, "result", delivered.summary);
  }

  return {
    kind: "fake",
    snapshot: async (): Promise<Snapshot> => ({ proposals, teams, tasks, messages, signoffs }),
    agents: async () => agents.list(),
    async propose(goal) {
      if (!goal.trim()) fail("The goal is empty.");
      const proposal = draft(goal.trim());
      proposals = [...proposals, proposal];
      emit({ type: "team.proposed", proposal });
      return proposal;
    },
    async editProposal(proposalId, edit: ProposalEdit) {
      const current = proposals.find((p) => p.id === proposalId) ?? fail("There is no such proposal.");
      const next = { ...current, ...edit };
      proposals = proposals.map((p) => (p.id === proposalId ? next : p));
      emit({ type: "team.proposal_updated", proposal: next });
      return next;
    },
    async approve(proposalId) {
      const p = proposals.find((x) => x.id === proposalId) ?? fail("There is no such proposal.");
      const issues = problems(p);
      if (issues.length) fail(issues.join(" "));
      const floor = lowestFreeOffice(new Set(teams.map((t) => t.floor)), firstLevel);
      const teamId = id("team");
      const ordered = [...p.members].sort((a, b) => Number(a.role !== "lead") - Number(b.role !== "lead"));
      const people = ordered.map((m, index) => {
        const agent = agents.create({ name: m.name.trim(), harness: m.harness, role: m.role, teamId, desk: { level: floor, index } });
        return { id: agent.id, name: agent.name, role: m.role, title: m.title, studio: m.role === "lead" ? "" : (m.studio ?? "") };
      });
      const created: Team = {
        id: teamId,
        name: p.name.trim(),
        goal: p.goal.trim(),
        floor,
        leadId: people[0].id,
        memberIds: people.slice(1).map((x) => x.id),
        people,
        deliverables: p.deliverables,
        signoffs: p.signoffs,
        status: "working",
        round: 1,
        summary: "",
        result: "",
        createdAt: Date.now() / 1000,
      };
      teams = [...teams, created];
      proposals = proposals.filter((x) => x.id !== proposalId);
      emit({ type: "team.created", team: created });
      emit({ type: "team.proposal_updated", proposal: { ...p, status: "approved", teamId } });
      say(created, USER, created.leadId, "goal", created.goal);
      run(teamId);
      return created;
    },
    async reject(proposalId) {
      const p = proposals.find((x) => x.id === proposalId);
      proposals = proposals.filter((x) => x.id !== proposalId);
      if (p) emit({ type: "team.proposal_rejected", proposal: { ...p, status: "rejected" } });
    },
    async keep(teamId) {
      const t = team(teamId) ?? fail("There is no such team.");
      if (t.status !== "delivered") fail("A team can be kept once it has delivered.");
      setTeam({ ...t, status: "kept" });
    },
    async addGoal(teamId, goal) {
      const t = team(teamId) ?? fail("There is no such team.");
      if (t.status !== "delivered" && t.status !== "kept") fail("This team is still working on its goal.");
      if (!goal.trim()) fail("The goal is empty.");
      const next: Team = { ...t, goal: goal.trim(), round: t.round + 1, status: "working", summary: "", result: "", deliverables: [goal.trim()] };
      setTeam(next);
      say(next, USER, next.leadId, "goal", next.goal);
      run(teamId);
    },
    async dismiss(teamId) {
      const t = team(teamId) ?? fail("There is no such team.");
      teams = teams.filter((x) => x.id !== teamId);
      tasks = tasks.filter((x) => x.teamId !== teamId);
      messages = messages.filter((x) => x.teamId !== teamId);
      for (const s of signoffs.filter((x) => x.teamId === teamId)) emit({ type: "approval.resolved", id: s.id, agentId: s.agentId, decision: "cancelled" });
      signoffs = signoffs.filter((x) => x.teamId !== teamId);
      for (const p of t.people) agents.remove(p.id);
      emit({ type: "team.dismissed", team: t });
    },
    async decide(signoffId, decision) {
      const s = signoffs.find((x) => x.id === signoffId) ?? fail("There is no such sign-off.");
      signoffs = signoffs.filter((x) => x.id !== signoffId);
      emit({ type: "approval.resolved", id: s.id, agentId: s.agentId, decision });
      const t = team(s.teamId);
      if (!t) return;
      const working: Team = { ...t, status: "working" };
      setTeam(working);
      say(working, USER, t.leadId, "signoff", `You answered "${s.title}": ${decision === ALLOW ? "approved" : "refused"}.`);
      later(() => finish(t.id, t.round), step);
    },
    async messageAgent(agentId, text) {
      const t = teams.find((x) => x.people.some((p) => p.id === agentId));
      if (!t || agentId === t.leadId || !text.trim()) return;
      const who = t.people.find((p) => p.id === agentId)!.name;
      say(t, USER, t.leadId, "direct_notice", `You told ${who}: "${text.trim()}"`);
    },
    subscribe(onEvent, onOpen) {
      listeners.add(onEvent);
      onOpen?.();
      return () => void listeners.delete(onEvent);
    },
  };
}
