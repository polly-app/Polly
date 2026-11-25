// Which design file the UI Studio's wall screen shows, and its state in words. Pure.
//
//   a team's floor   that team's canvas (one project; its newest version)
//   a studio floor   the canvas updated last, the studio's own before a team's
//   no canvas yet    null: the screen shows a staged sample, and F opens the designs dashboard
//
// Archived files and files that failed are passed over while there is anything else.

import type { DepartmentsData } from "../departmentState";
import type { Item } from "../types";
import { type Work, worksOf } from "../work";

/** Whether the result an item belongs to was archived (every version carries the time). */
const archived = (item: Item): boolean => !!(item as Item & { archivedAt?: number | null }).archivedAt;

/** The newest version of the canvas the designs screen shows, or null when there is none. */
export function shownDesign(data: DepartmentsData, deptId: string, teamId: string | null = null): Item | null {
  if (!data.departments[deptId]) return null;
  const works = worksOf(data, deptId, "designs", teamId).filter((w) => !archived(w.newest));
  const own = teamId ? works : works.filter((w) => w.job?.from.kind !== "team");
  const pick = (list: Work[]) => {
    const live = list.filter((w) => w.newest.state !== "failed");
    const from = live.length ? live : list;
    return from.reduce<Work | null>((best, w) => (!best || w.newest.updatedAt > best.newest.updatedAt ? w : best), null);
  };
  return (pick(own) ?? pick(works))?.newest ?? null;
}

/** A design file's state, as the screen's header says it. */
export const DESIGN_STATE_WORD: Record<Item["state"], string> = {
  making: "Being made",
  review: "Waiting for you",
  approved: "Approved",
  commented: "Being made",
  redo: "Being made",
  failed: "Not finished",
};
