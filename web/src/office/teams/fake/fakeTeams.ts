// A team backend that lives in the page, for a plain browser with no backend running: one team
// with a chat already going, and one proposal waiting for you. A post you send goes to the Lead
// (or whoever you tag), who answers and hands on with a tag, the way the real agents do. It sends
// the same events as the real backend, so everything downstream is the real code. Nothing here
// calls a model.

import type { FileRef } from "../../agents/types";
import type { RoutineInput, TeamsApi } from "../api";
import { tagTarget } from "../mentions";
import { type AgentLite, POLLY, type Post, type PostKind, type Proposal, type ProposalEdit, ROUTINE, type Snapshot, type Team, type TeamEvent, USER } from "../types";

export type FakeOptions = {
  /** Milliseconds before a fake agent answers. */
  step?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
};

const now = () => Date.now() / 1000;

function seed(): { team: Team; posts: Post[]; proposal: Proposal } {
  const t0 = now() - 3600 * 3;
  const team: Team = {
    id: "fake-team-launch",
    name: "Launch Crew",
    goal: "Get the spring launch out: a landing page, a launch email to the waitlist and three social posts, all in one voice.",
    floor: 3,
    leadId: "fake-mira",
    memberIds: ["fake-theo", "fake-nia", "fake-omar"],
    people: [
      { id: "fake-mira", name: "Mira", role: "lead", title: "Team Lead", about: "Splits the work, reviews it and reports to the Chief of Staff.", apps: ["notion", "slack"] },
      { id: "fake-theo", name: "Theo", role: "member", title: "Researcher", about: "Finds what competitors say and what customers ask.", apps: ["googledrive"] },
      { id: "fake-nia", name: "Nia", role: "member", title: "Writer", about: "Writes the page, the email and the posts.", apps: ["notion", "gmail"] },
      { id: "fake-omar", name: "Omar", role: "member", title: "Analyst", about: "Reads the waitlist numbers and checks what lands.", apps: ["googlesheets"] },
    ],
    status: "quiet",
    routine: { name: "Morning check-in", message: "Say what you did yesterday and what is next.", timing: { every: "weekdays", at: "09:30" }, who: ["fake-mira"], enabled: true, nextRunAt: t0 + 86400, lastRunAt: null, when: "Every weekday at 09:30" },
    summary: "",
    createdAt: t0,
    lastAt: t0,
  };
  const script: [string, PostKind, string][] = [
    [POLLY, "system", "Launch Crew was made: Mira leads, with Theo, Nia and Omar."],
    [POLLY, "system", "Routine: Morning check-in, every weekday at 09:30."],
    ["chief", "message", "@Mira Here is the brief.\n\nGet the spring launch out: a landing page, a launch email to the waitlist and three social posts, all in one voice."],
    ["fake-mira", "message", "Thanks. Plan: @Theo pull the three things customers ask most and what the two closest competitors promise. @Omar how big is the waitlist and which segment opens most? @Nia hold until Theo is back, then draft the page first; the email and posts follow its voice."],
    ["fake-theo", "message", "Top asks from support: does it work offline, can a team share one plan, is there an export. Competitors lead with price and speed; neither talks about sharing. That's our gap. @Nia notes are in the team space under Research."],
    ["fake-omar", "message", "4,212 on the waitlist. Small teams (2-10 people) open 61% of our mails, solo users 38%. I'd write for the small team first. @Mira"],
    ["fake-nia", "message", "Got both. Headline idea: \"One plan for the whole team, even offline.\" Draft of the page is in the space. @Mira can you look before I start the email?"],
    ["fake-mira", "message", "Good call on sharing. Two changes: lead with the team angle in the first line, and move pricing up. @Nia go ahead with the email after that. @You do you want the launch on Tuesday or Thursday?"],
  ];
  const posts = script.map(([fromId, kind, text], i): Post => ({
    id: `fake-post-${i + 1}`,
    teamId: team.id,
    fromId,
    kind,
    text,
    mentions: [...text.matchAll(/@([A-Za-z]+)/g)].map((m) => tagTarget(m[1], team.people)).filter((x): x is string => !!x && x !== "everyone"),
    at: t0 + i * 420,
  }));
  team.lastAt = posts.at(-1)!.at;
  team.status = "needs_you";
  const proposal: Proposal = {
    id: "fake-proposal-inbox",
    goal: "Keep the support inbox under control: answer the common questions, book callbacks on the calendar, and flag anything urgent to the boss.",
    name: "Front Desk",
    status: "pending",
    teamId: null,
    createdAt: now() - 120,
    routine: { name: "Callback check", message: "Look for promised callbacks that are not booked yet.", timing: { every: "weekdays", at: "10:00" }, who: ["Ravi"] },
    members: [
      { name: "Ines", role: "lead", title: "Team Lead", about: "Routes each email to the right person and keeps the boss posted.", harness: "claude-code", instructions: "", apps: ["gmail"] },
      { name: "Ravi", role: "member", title: "Dispatch", about: "Books callbacks and visits on the calendar.", harness: "claude-code", instructions: "", apps: ["googlecalendar", "gmail"] },
      { name: "Lena", role: "member", title: "Replies", about: "Drafts answers to the questions that come in every day.", harness: "claude-code", instructions: "", apps: ["gmail", "notion"] },
    ],
  };
  return { team, posts, proposal };
}

export function createFakeTeams(options: FakeOptions = {}): TeamsApi {
  const step = options.step ?? 1600;
  const later = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const listeners = new Set<(event: TeamEvent) => void>();
  const emit = (event: TeamEvent) => listeners.forEach((l) => l(event));
  const start = seed();
  let teams: Team[] = [start.team];
  let posts: Post[] = start.posts;
  let proposals: Proposal[] = [start.proposal];
  const agents = new Map<string, AgentLite>();
  for (const p of start.team.people) agents.set(p.id, { id: p.id, name: p.name, teamId: start.team.id, state: "idle", currentTask: "" });
  let seq = 100;
  const id = (prefix: string) => `fake-${prefix}-${seq++}`;

  const team = (teamId: string): Team => {
    const t = teams.find((x) => x.id === teamId);
    if (!t) throw new Error("There is no such team.");
    return t;
  };
  const setTeam = (next: Team) => {
    teams = teams.map((t) => (t.id === next.id ? next : t));
    emit({ type: "team.updated", team: next });
  };
  const setState = (agentId: string, state: AgentLite["state"]) => {
    const a = agents.get(agentId);
    if (!a || a.state === state) return;
    const next = { ...a, state, currentTask: state === "working" ? "Reading the team chat" : "" };
    agents.set(agentId, next);
    emit({ type: "agent.updated", agent: next });
  };
  const add = (t: Team, fromId: string, text: string, kind: PostKind = "message", files: FileRef[] = []): Post => {
    const mentions = [...text.matchAll(/@([A-Za-z]+)/g)].map((m) => tagTarget(m[1], t.people)).filter((x): x is string => !!x && x !== "everyone");
    const post: Post = { id: id("post"), teamId: t.id, fromId, kind, text, mentions, at: now(), ...(files.length ? { files } : {}) };
    posts = [...posts, post];
    emit({ type: "team.post", post });
    setTeam({ ...team(t.id), lastAt: post.at, status: mentions.includes(USER) ? "needs_you" : team(t.id).status });
    return post;
  };

  // What each fake person says when woken: a short, plausible answer that hands on with a tag.
  const answer = (t: Team, agentId: string, asked: string): string => {
    const me = t.people.find((p) => p.id === agentId)!;
    const lead = t.people.find((p) => p.role === "lead")!;
    if (me.role === "lead") {
      const helper = t.people.find((p) => p.role === "member")!;
      return `On it. @${helper.name} can you take this: "${asked.replace(/@\w+\s*/g, "").slice(0, 80)}"? Post what you find and tag me.`;
    }
    return `Done: I looked into "${asked.replace(/@\w+\s*/g, "").slice(0, 60)}" and put my notes in the team space. @${lead.name} over to you.`;
  };
  const wake = (teamId: string, agentId: string, asked: string, hops: number) => {
    setState(agentId, "working");
    setTeam({ ...team(teamId), status: team(teamId).status === "needs_you" ? "needs_you" : "working" });
    later(() => {
      setState(agentId, "idle");
      if (!teams.some((x) => x.id === teamId)) return;
      const t = team(teamId);
      const post = add(t, agentId, answer(t, agentId, asked));
      const next = post.mentions.filter((m) => m !== agentId && m !== USER);
      if (hops > 0 && next.length) next.forEach((n) => wake(teamId, n, asked, hops - 1));
      else if (team(teamId).status === "working") setTeam({ ...team(teamId), status: "quiet" });
    }, step);
  };

  // Files attached in the demo, kept in the page.
  const kept = new Map<string, { ref: FileRef; blob: Blob }>();

  const api: TeamsApi = {
    kind: "fake",
    snapshot: async (): Promise<Snapshot> => ({ proposals, teams, posts }),
    agents: async () => [...agents.values()],
    async editProposal(pid: string, edit: ProposalEdit) {
      const p = proposals.find((x) => x.id === pid);
      if (!p) throw new Error("There is no such proposal.");
      const next: Proposal = { ...p, ...edit, routine: edit.routine === undefined ? p.routine : edit.routine };
      proposals = proposals.map((x) => (x.id === pid ? next : x));
      emit({ type: "team.proposal_updated", proposal: next });
      return next;
    },
    async approve(pid: string) {
      const p = proposals.find((x) => x.id === pid);
      if (!p) throw new Error("There is no such proposal.");
      const used = new Set(teams.map((t) => t.floor));
      let floor = 2;
      while (used.has(floor)) floor++;
      const people = [...p.members].sort((a, b) => Number(a.role !== "lead") - Number(b.role !== "lead")).map((m) => ({ id: id("agent"), name: m.name, role: m.role, title: m.title, about: m.about, apps: m.apps }));
      const t: Team = {
        id: id("team"),
        name: p.name,
        goal: p.goal,
        floor,
        leadId: people[0].id,
        memberIds: people.slice(1).map((x) => x.id),
        people,
        status: "quiet",
        routine: p.routine ? { ...p.routine, who: p.routine.who.map((n) => people.find((x) => x.name === n)?.id ?? people[0].id), enabled: true, nextRunAt: now() + 86400, lastRunAt: null, when: "Every weekday at 10:00" } : null,
        summary: "",
        createdAt: now(),
        lastAt: now(),
      };
      for (const x of people) agents.set(x.id, { id: x.id, name: x.name, teamId: t.id, state: "idle", currentTask: "" });
      proposals = proposals.filter((x) => x.id !== pid);
      teams = [...teams, t];
      emit({ type: "team.proposal_updated", proposal: { ...p, status: "approved", teamId: t.id } });
      emit({ type: "team.created", team: t });
      add(t, POLLY, `${t.name} was made: ${people[0].name} leads, with ${people.slice(1).map((x) => x.name).join(", ")}.`, "system");
      add(t, "chief", `@${people[0].name} Here is the brief.\n\n${t.goal}`);
      wake(t.id, t.leadId, t.goal, 1);
      return t;
    },
    async reject(pid: string) {
      const p = proposals.find((x) => x.id === pid);
      proposals = proposals.filter((x) => x.id !== pid);
      if (p) emit({ type: "team.proposal_rejected", proposal: { ...p, status: "rejected" } });
    },
    async post(teamId: string, text: string, fileIds: string[] = []) {
      const t = team(teamId);
      const refs = fileIds.flatMap((f) => (kept.has(f) ? [kept.get(f)!.ref] : []));
      if (!text.trim() && !refs.length) throw new Error("The message is empty.");
      if (t.status !== "quiet") setTeam({ ...t, status: "quiet" });
      const post = add(team(teamId), USER, text, "message", refs);
      const tagged = post.mentions.filter((m) => m !== USER);
      const asked = text.trim() || `the ${refs.length === 1 ? "file" : "files"} you attached (${refs.map((r) => r.name).join(", ")})`;
      (tagged.length ? tagged : [t.leadId]).forEach((who) => wake(teamId, who, asked, 1));
      return post;
    },
    async upload(_teamId: string, file: File) {
      await new Promise((r) => setTimeout(r, 350));
      const ref: FileRef = { id: id("file"), name: file.name, mime: file.type || "application/octet-stream", size: file.size };
      kept.set(ref.id, { ref, blob: file });
      return ref;
    },
    async file(_teamId: string, fileId: string) {
      const f = kept.get(fileId);
      if (!f) throw new Error("The file is gone.");
      return f.blob;
    },
    async rename(teamId: string, name: string) {
      setTeam({ ...team(teamId), name });
      add(team(teamId), POLLY, `You renamed the team to ${name}.`, "system");
    },
    async setRoutine(teamId: string, r: RoutineInput) {
      const t = team(teamId);
      const who = r.who.map((n) => t.people.find((p) => p.name === n)?.id).filter((x): x is string => !!x);
      setTeam({ ...t, routine: { name: r.name, message: r.message, timing: r.timing, who: who.length ? who : [t.leadId], enabled: r.enabled ?? true, nextRunAt: now() + 3600, lastRunAt: null, when: "On its schedule" } });
      add(team(teamId), POLLY, `You set the routine: ${r.name}.`, "system");
    },
    async toggleRoutine(teamId: string, enabled: boolean) {
      const t = team(teamId);
      if (t.routine) setTeam({ ...t, routine: { ...t.routine, enabled } });
    },
    async removeRoutine(teamId: string) {
      const t = team(teamId);
      if (!t.routine) return;
      const name = t.routine.name;
      setTeam({ ...t, routine: null });
      add(team(teamId), POLLY, `You removed the routine ${name}.`, "system");
    },
    async runRoutine(teamId: string) {
      const t = team(teamId);
      if (!t.routine) return;
      const r = t.routine;
      const tags = r.who.map((w) => `@${t.people.find((p) => p.id === w)?.name ?? "Lead"}`).join(" ");
      add(t, ROUTINE, `${tags} ${r.name}: ${r.message}`, "routine");
      r.who.forEach((w) => wake(teamId, w, r.message, 0));
    },
    async dismiss(teamId: string) {
      const t = team(teamId);
      teams = teams.filter((x) => x.id !== teamId);
      posts = posts.filter((p) => p.teamId !== teamId);
      emit({ type: "team.dismissed", team: t });
    },
    subscribe(onEvent, onOpen) {
      listeners.add(onEvent);
      onOpen?.();
      return () => void listeners.delete(onEvent);
    },
  };
  return api;
}
