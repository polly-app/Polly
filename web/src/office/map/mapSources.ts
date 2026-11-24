// The stores, read into the plain inputs of the map model: who is on staff, where each one sits,
// which floors exist. Each function takes the store values as arguments, so the view calls them
// from memos and the teleport calls them with the stores' current values. No React here.

import type { HubData } from "../hub/hubState";
import { CHIEF_SEAT, CHIEF_STAND } from "../hub/office/chiefSeat";
import { liveAgents } from "../interior/agentPoses";
import { deskLevel } from "../interior/assignment";
import { inHq } from "../interior/building";
import { floorLabel } from "../interior/floorLabel";
import { layoutFor } from "../interior/layouts";
import type { AgentSpec } from "../interior/roster";
import { officeOrdinal } from "../interior/officeLevels";
import { AMENITY_LEVEL, CEO_LEVEL, MEETING_LEVEL, plateFor } from "../interior/specialFloors";
import type { Desk } from "../interior/types";
import { hqPeople, teamFloorNames } from "../teams/teamFloors";
import type { TeamsState } from "../teams/teamsStore";
import type { Pose } from "./landingSpot";
import type { Ask, FloorInput, MapAgent, MapState, Seat, TeamInput } from "./mapModel";

/** The Chief of Staff's id in `agents`, or null. */
export const chiefIdOf = (hub: HubData): string | null => hub.agents.find((a) => a.role === "chief")?.id ?? null;

/**
 * Everyone on staff, once each: the tablet's agents, plus the people in the building the tablet
 * does not list (in the demo, a team's people are in the roster and the teams store only).
 */
export function collectAgents(hub: HubData, roster: readonly AgentSpec[], teams: TeamsState): MapAgent[] {
  const titles = new Map<string, { title: string; lead: boolean }>();
  for (const team of teams.teams) for (const p of team.people) titles.set(p.id, { title: p.title, lead: p.role === "lead" });
  const roleOf = (id: string, role: "chief" | "lead" | "member" | null): string => {
    if (role === "chief") return "Chief of Staff";
    const t = titles.get(id);
    if (t) return t.title ? `${t.title}${t.lead && !/lead/i.test(t.title) ? ", team lead" : ""}` : t.lead ? "Team lead" : "Team member";
    return role === "lead" ? "Lead" : "Staff";
  };

  const out: MapAgent[] = [];
  const seen = new Set<string>();
  for (const a of hub.agents) {
    seen.add(a.id);
    const trouble = a.state === "stuck" || a.state === "offline" ? (a.stateDetail ?? "") : "";
    out.push({
      id: a.id,
      name: a.name,
      role: roleOf(a.id, a.role),
      state: a.state,
      task: trouble || a.currentTask || hub.activity[a.id] || "",
      teamId: a.teamId,
    });
  }
  for (const spec of roster) {
    if (seen.has(spec.id)) continue;
    seen.add(spec.id);
    const lite = teams.agents[spec.id];
    const state: MapState = spec.state ?? lite?.state ?? (spec.status === "busy" ? "working" : "idle");
    out.push({ id: spec.id, name: spec.name, role: roleOf(spec.id, null), state, task: spec.currentTask ?? lite?.currentTask ?? "", teamId: spec.teamId ?? null });
  }
  // A team's people who sit in a studio's tower are in no HQ roster (in the demo, not on the tablet either).
  for (const team of teams.teams)
    for (const p of team.people) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      const lite = teams.agents[p.id];
      out.push({ id: p.id, name: p.name, role: roleOf(p.id, null), state: lite?.state ?? "idle", task: lite?.currentTask ?? "", teamId: team.id });
    }
  return out;
}

/** The desk a Desk_Id names at this seed, or null. */
export function deskOf(deskId: string | undefined, seed: number): { level: number; desk: Desk } | null {
  const level = deskId ? deskLevel(deskId) : null;
  if (level === null) return null;
  const desk = inHq(() => layoutFor(level, seed)).desks.find((d) => d.id === deskId);
  return desk ? { level, desk } : null;
}

/** Each agent's seat: the chair at its desk, or the Chief's chair on the top floor. */
export function collectSeats(agents: readonly MapAgent[], assignment: Readonly<Record<string, string>>, seed: number, chiefId: string | null): Record<string, Seat> {
  const seats: Record<string, Seat> = {};
  for (const a of agents) {
    if (a.id === chiefId) {
      seats[a.id] = { level: CEO_LEVEL, x: CHIEF_SEAT.x, z: CHIEF_SEAT.z };
      continue;
    }
    const found = deskOf(assignment[a.id], seed);
    if (found) seats[a.id] = { level: found.level, x: found.desk.seat[0], z: found.desk.seat[1] };
  }
  return seats;
}

/** Whether the Chief is on its feet beside the desk (see `chiefClip` in hub/office/ChiefOffice.tsx). */
const chiefStands = (state: MapState) => state === "needs_you" || state === "stuck";

/**
 * Where agents are right now when that is not their chair: the live pose of agents on mounted
 * floors, and the Chief on its feet. Values are rounded to 0.1 m so a memo can compare them.
 */
export function collectLive(agents: readonly MapAgent[], chiefId: string | null): Record<string, Seat> {
  const round = (v: number) => Math.round(v * 10) / 10;
  const live: Record<string, Seat> = {};
  for (const a of agents) {
    if (a.id === chiefId) {
      if (chiefStands(a.state)) live[a.id] = { level: CEO_LEVEL, x: CHIEF_STAND.x, z: CHIEF_STAND.z };
      continue;
    }
    const entry = liveAgents.get(a.id);
    if (entry) live[a.id] = { level: entry.level, x: round(entry.brain.pose.x), z: round(entry.brain.pose.z) };
  }
  return live;
}

/** True when two live maps say the same thing. */
export function sameLive(a: Readonly<Record<string, Seat>>, b: Readonly<Record<string, Seat>>): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => b[k] && a[k].level === b[k].level && a[k].x === b[k].x && a[k].z === b[k].z);
}

/** The floors the building lists: the lobby, the office floors that exist, and the special floors. */
export function collectFloors(
  officeFloors: readonly number[],
  amenityListed: boolean,
  roster: readonly AgentSpec[],
  assignment: Readonly<Record<string, string>>,
  teams: TeamsState,
): FloorInput[] {
  const names = teamFloorNames(teams.teams);
  // The same words as the lift's floor picker, so a floor has one name everywhere.
  const floor = (level: number, kind: FloorInput["kind"]): FloorInput => ({ level, label: floorLabel(level, roster, assignment, names, officeFloors), kind, half: inHq(() => plateFor(level)).half });
  const floors: FloorInput[] = [floor(0, "lobby")];
  for (const level of [...officeFloors].sort((a, b) => officeOrdinal(a) - officeOrdinal(b))) floors.push(floor(level, "office"));
  floors.push(floor(MEETING_LEVEL, "meeting"));
  if (amenityListed) floors.push(floor(AMENITY_LEVEL, "amenity"));
  floors.push(floor(CEO_LEVEL, "chief"));
  return floors;
}

/** The teams on their HQ floors: the people who sit there (those in a studio are in its tower). */
export const collectTeams = (teams: TeamsState): TeamInput[] => teams.teams.map((t) => ({ id: t.id, name: t.name, floor: t.floor, memberIds: hqPeople(t).map((p) => p.id) }));

export const collectAsks = (hub: HubData): Ask[] => hub.approvals.map((a) => ({ agentId: a.agentId, title: a.title, createdAt: a.createdAt }));

/** What the teleport needs to land next to an agent. */
export type AgentSpot = {
  level: number;
  /** Where the agent's body is and the way it faces, HQ-local. */
  pose: Pose;
  /** A spot known to be free next to it (the desk's approach point), or null. */
  fallback: { x: number; z: number } | null;
};

/**
 * Where an agent is right now, for landing next to it: the live pose when its floor is mounted,
 * else its chair. Null when it has no place in the building.
 */
export function agentSpot(agent: Pick<MapAgent, "id" | "state">, assignment: Readonly<Record<string, string>>, seed: number, chiefId: string | null): AgentSpot | null {
  if (agent.id === chiefId) {
    if (chiefStands(agent.state)) {
      // On its feet, it turns to the player: land on the room side of it.
      return { level: CEO_LEVEL, pose: { x: CHIEF_STAND.x, z: CHIEF_STAND.z, yaw: Math.atan2(-CHIEF_STAND.x, -CHIEF_STAND.z) }, fallback: null };
    }
    return { level: CEO_LEVEL, pose: { x: CHIEF_SEAT.x, z: CHIEF_SEAT.z, yaw: CHIEF_SEAT.yaw }, fallback: { x: CHIEF_STAND.x, z: CHIEF_STAND.z } };
  }
  const found = deskOf(assignment[agent.id], seed);
  if (!found) return null;
  const { level, desk } = found;
  const fallback = { x: desk.approach[0], z: desk.approach[1] };
  const live = liveAgents.get(agent.id);
  if (live && live.level === level) return { level, pose: { x: live.brain.pose.x, z: live.brain.pose.z, yaw: live.brain.pose.yaw }, fallback };
  return { level, pose: { x: desk.seat[0], z: desk.seat[1], yaw: desk.facing }, fallback };
}

/** Another person in the shared office, where the map should show them. */
export type PeerMarker = { id: string; name: string; initial: string; level: number | null; x: number; z: number };

/**
 * Other people, from their latest known states: those inside the HQ on their floor (`level`),
 * everyone else on the island (people in a department's tower show at the tower, like the player).
 * Positions rounded to a metre so the map only redraws when someone really moves.
 */
export function collectPeers(peers: Iterable<{ id: string; name: string; track: { samples: { s: { p: [number, number, number]; sp: { k: string; id?: string; level?: number } } }[] } }>): PeerMarker[] {
  const out: PeerMarker[] = [];
  for (const p of peers) {
    const s = p.track.samples.at(-1)?.s;
    if (!s) continue;
    const inHq = s.sp.k === "building" && s.sp.id === "hq";
    out.push({
      id: p.id,
      name: p.name,
      initial: Array.from(p.name.trim())[0]?.toUpperCase() ?? "?",
      level: inHq ? (s.sp.level ?? 0) : null,
      x: Math.round(s.p[0] * 4) / 4,
      z: Math.round(s.p[2] * 4) / 4,
    });
  }
  return out;
}

export const samePeers = (a: readonly PeerMarker[], b: readonly PeerMarker[]): boolean =>
  a.length === b.length && a.every((m, i) => m.id === b[i].id && m.level === b[i].level && m.x === b[i].x && m.z === b[i].z && m.name === b[i].name);
