// A team and a task for the tests.
import type { Task, Team } from "../types";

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
  deliverables: [],
  signoffs: [],
  status: "working",
  round: 1,
  summary: "",
  result: "",
  createdAt: 0,
  ...over,
});

export const task = (id: string, over: Partial<Task> = {}): Task => ({ id, teamId: "team-1", round: 1, title: `Task ${id}`, detail: "", ownerId: "a1", status: "todo", note: "", result: "", updatedAt: 0, ...over });
