// What the agents dashboard shows (the CEO office's wall screen and its full-screen view, so their
// numbers match): the headline counts, what waits on the user, who is working on what, everyone by
// floor, and the departments' work. Pure: worked out from the tablet's data (`HubData`), the
// departments' data, the clock, and where each agent sits.

import { type DepartmentsData, waitingCount } from "../departments/departmentState";
import type { ActivityLog } from "./activityLog";
import type { Agent, AgentState, Approval } from "../hub/contract";
import { STATE_LABEL } from "../hub/hubState";
import type { HubData } from "../hub/hubState";

export type DashPerson = {
  id: string;
  name: string;
  /** "Chief of Staff", "Lead", or the floor ("Floor 3"). */
  place: string;
  state: AgentState;
  stateLabel: string;
  /** What it is on: the task while working, the reason while stuck or offline, else "". */
  task: string;
  /** Its latest activity line ("Reading the brief"), or "". */
  activity: string;
  chief: boolean;
};

export type DashAsk = {
  id: string;
  agentId: string;
  who: string;
  kind: "approval" | "question";
  title: string;
  detail: string;
  /** "just now", "4 min ago", "2 h ago". */
  age: string;
};

/** One line of the activity table. */
export type DashRow = { id: number; time: string; agentId: string; who: string; text: string; place: string; state: AgentState; stateLabel: string; span: string };

/** A department with work on: jobs being made, results waiting for review. */
export type DashboardDept = { id: string; name: string; making: number; review: number };

export type Dashboard = {
  total: number;
  counts: Record<AgentState, number>;
  /** Approvals and questions waiting, oldest first. */
  asks: DashAsk[];
  /** The age of the oldest ask, or "". */
  oldest: string;
  /** Working agents, the Chief first, then by floor and name. */
  working: DashPerson[];
  /** Stuck and offline: the ones that need a look. */
  trouble: DashPerson[];
  /** Everyone, the Chief first, then by floor and name. */
  everyone: DashPerson[];
  /** "Good morning", "Good afternoon", "Good evening". */
  greeting: string;
  /** "Saturday 21 November". */
  date: string;
  /** Departments with something on (hidden when none). */
  departments: DashboardDept[];
  /** Working share of the team, 0..1, and a word for it. */
  share: number;
  mood: "Busy" | "Steady" | "Quiet";
  /** The latest activity, newest first. */
  rows: DashRow[];
  /** Activity in each 10 minutes of the last two hours, oldest first (12 numbers). */
  pulse: number[];
  /** Lines logged in the last two hours. */
  recent: number;
  /** How long each ask has waited, in minutes, oldest first. */
  askMinutes: number[];
};

const pad2 = (n: number) => String(n).padStart(2, "0");
/** "4m", "1h 12m": how long, short. */
export function spanOf(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${pad2(m % 60)}m`;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** An approval's time in milliseconds: the backend sends seconds (Python's time.time()). */
const msOf = (t: number) => (t < 1e12 ? t * 1000 : t);

/** "just now", "4 min ago", "2 h ago", "3 d ago". */
export function ageOf(then: number, now: number): string {
  const s = Math.max(0, (now - then) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export function greetingFor(hour: number): string {
  if (hour < 5 || hour >= 18) return "Good evening";
  if (hour < 12) return "Good morning";
  return "Good afternoon";
}

/**
 * `floorOf` gives an agent's floor (null when it has no desk; by default none). `now` is in
 * milliseconds.
 */
export function dashboardModel(
  data: HubData,
  depts: DepartmentsData,
  now: number,
  floorOf: (agentId: string) => number | null = () => null,
  log: ActivityLog = { lines: [], workingSince: {} },
): Dashboard {
  const counts: Record<AgentState, number> = { idle: 0, working: 0, needs_you: 0, stuck: 0, offline: 0 };
  const byId = new Map<string, Agent>(data.agents.map((a) => [a.id, a]));
  const person = (a: Agent): DashPerson => {
    const chief = a.role === "chief";
    const floor = floorOf(a.id);
    const place = chief ? "Chief of Staff" : floor !== null ? `Floor ${floor}` : a.role === "lead" ? "Lead" : "No desk";
    const task = a.state === "working" ? a.currentTask : a.state === "stuck" || a.state === "offline" ? (a.stateDetail ?? a.currentTask) : a.state === "needs_you" ? a.currentTask : "";
    return { id: a.id, name: a.name, place, state: a.state, stateLabel: STATE_LABEL[a.state], task: task ?? "", activity: data.activity[a.id] ?? "", chief };
  };
  for (const a of data.agents) counts[a.state] += 1;
  const people = data.agents.map(person);
  const rank = (p: DashPerson) => (p.chief ? -1 : (floorOf(p.id) ?? 999));
  const everyone = [...people].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const asks = [...data.approvals]
    .sort((a: Approval, b: Approval) => a.createdAt - b.createdAt)
    .map((a) => ({ id: a.id, agentId: a.agentId, who: byId.get(a.agentId)?.name ?? "Someone", kind: a.kind, title: a.title, detail: a.detail, age: ageOf(msOf(a.createdAt), now) }));
  const d = new Date(now);
  const departments = Object.values(depts.departments)
    .filter((dp) => dp.status === "ready")
    .map((dp) => ({
      id: dp.id,
      name: dp.name,
      making: Object.values(depts.items).filter((i) => i.departmentId === dp.id && i.state === "making").length,
      review: waitingCount(depts, dp.id),
    }))
    .filter((dp) => dp.making + dp.review > 0)
    .sort((a, b) => b.review - a.review || b.making - a.making || a.name.localeCompare(b.name));
  const placeOf = new Map(people.map((p) => [p.id, p.place]));
  const rows: DashRow[] = log.lines.slice(0, 12).map((l) => {
    const t = new Date(l.at);
    const since = log.workingSince[l.agentId];
    const current = byId.get(l.agentId);
    return {
      id: l.id,
      time: `${pad2(t.getHours())}:${pad2(t.getMinutes())}`,
      agentId: l.agentId,
      who: l.name,
      text: l.text,
      place: placeOf.get(l.agentId) ?? "",
      state: l.state,
      stateLabel: STATE_LABEL[l.state],
      span: l.state === "working" && current?.state === "working" && since !== undefined ? spanOf(now - since) : "",
    };
  });
  const BUCKET = 10 * 60000;
  const pulse = Array.from({ length: 12 }, () => 0);
  let recent = 0;
  for (const l of log.lines) {
    const back = Math.floor((now - l.at) / BUCKET);
    if (back >= 0 && back < 12) {
      pulse[11 - back] += 1;
      recent += 1;
    }
  }
  const total = data.agents.length;
  const share = total ? counts.working / total : 0;
  return {
    share,
    mood: share >= 0.5 ? "Busy" : share > 0 ? "Steady" : "Quiet",
    rows,
    pulse,
    recent,
    askMinutes: data.approvals.map((a) => Math.max(0, (now - msOf(a.createdAt)) / 60000)).sort((a, b) => b - a),
    total,
    counts,
    asks,
    oldest: asks[0]?.age ?? "",
    working: everyone.filter((p) => p.state === "working"),
    trouble: everyone.filter((p) => p.state === "stuck" || p.state === "offline"),
    everyone,
    greeting: greetingFor(d.getHours()),
    date: `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`,
    departments,
  };
}

/** Changes only when the drawing would (ages to the minute, the date to the day). */
export function dashboardKey(o: Dashboard): string {
  return JSON.stringify([
    o.counts,
    o.asks.map((a) => [a.id, a.who, a.title, a.age]),
    o.everyone.map((p) => [p.id, p.name, p.place, p.state, p.task, p.activity]),
    o.departments.map((d) => [d.id, d.name, d.making, d.review]),
    o.rows.map((r) => [r.id, r.span]),
    o.pulse,
    o.greeting,
    o.date,
  ]);
}
