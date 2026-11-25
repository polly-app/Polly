// A team, a post and a proposal for the tests.
import type { Post, Proposal, Team } from "../types";

export const team = (over: Partial<Team> = {}): Team => ({
  id: "team-1",
  name: "Blue Team",
  goal: "Do the thing",
  floor: 3,
  leadId: "a0",
  memberIds: ["a1", "a2"],
  people: [
    { id: "a0", name: "Mira", role: "lead", title: "Team Lead" },
    { id: "a1", name: "Theo", role: "member", title: "Researcher" },
    { id: "a2", name: "Nia", role: "member", title: "Designer" },
  ],
  status: "quiet",
  routine: null,
  summary: "",
  createdAt: 0,
  lastAt: 0,
  ...over,
});

export const post = (id: string, over: Partial<Post> = {}): Post => ({ id, teamId: "team-1", fromId: "a0", kind: "message", text: `Post ${id}`, mentions: [], at: 10, ...over });

export const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: "p1",
  goal: "Do the thing",
  name: "Blue Team",
  members: [
    { name: "Mira", role: "lead", title: "Team Lead", about: "Runs it.", harness: "claude-code", instructions: "", apps: [] },
    { name: "Theo", role: "member", title: "Researcher", about: "Finds things.", harness: "claude-code", instructions: "", apps: ["googledrive"] },
  ],
  routine: null,
  status: "pending",
  teamId: null,
  createdAt: 0,
  ...over,
});
