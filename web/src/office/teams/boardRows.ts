// What a task board shows for a team: three columns (To do, Doing, Done) of cards with a title
// and an owner, and a header. Used by the flat Teams view and by the wall board. Pure.

import { nameOf } from "./teamsStore";
import type { Task, TaskStatus, Team, TeamStatus } from "./types";

export type BoardCard = { id: string; title: string; owner: string; status: TaskStatus; note: string; result: string };
export type BoardColumn = { key: "todo" | "doing" | "done"; label: string; cards: BoardCard[] };

/** The column of a status: a blocked task stays in Doing, marked. */
const COLUMN_OF: Record<TaskStatus, BoardColumn["key"]> = { todo: "todo", doing: "doing", blocked: "doing", done: "done" };
const LABELS: Record<BoardColumn["key"], string> = { todo: "To do", doing: "Doing", done: "Done" };

/** The three columns of a team's tasks, each in the order the tasks were last touched. */
export function boardColumns(team: Team, tasks: readonly Task[]): BoardColumn[] {
  const columns: BoardColumn[] = (["todo", "doing", "done"] as const).map((key) => ({ key, label: LABELS[key], cards: [] }));
  for (const t of [...tasks].sort((a, b) => a.updatedAt - b.updatedAt || a.id.localeCompare(b.id))) {
    columns.find((c) => c.key === COLUMN_OF[t.status])!.cards.push({ id: t.id, title: t.title, owner: nameOf(team, t.ownerId), status: t.status, note: t.note, result: t.result });
  }
  return columns;
}

export type BoardView = {
  name: string;
  goal: string;
  status: TeamStatus;
  /** For example "3 of 5 done". Empty when there are no tasks. */
  progress: string;
  columns: BoardColumn[];
};

export function boardView(team: Team, tasks: readonly Task[]): BoardView {
  const columns = boardColumns(team, tasks);
  const total = tasks.length;
  return { name: team.name, goal: team.goal, status: team.status, progress: total === 0 ? "" : `${columns[2].cards.length} of ${total} done`, columns };
}

/** A short string that changes exactly when the board would look different. */
export const boardKey = (view: BoardView): string =>
  JSON.stringify([view.name, view.goal, view.status, view.columns.map((c) => c.cards.map((k) => [k.id, k.title, k.owner, k.status]))]);
