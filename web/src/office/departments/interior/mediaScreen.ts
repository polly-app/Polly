// Which piece each of the Media Studio's wall screens (Video, Posters) shows, and its state in
// words. Pure.
//
//   a team's floor   that team's newest piece of the kind
//   a studio floor   the piece updated last, the studio's own before a team's
//   none yet         null: the screen shows a staged sample, and F opens the studio's dashboard
//
// Archived pieces never show; failed ones only while there is nothing else.

import type { DepartmentsData } from "../departmentState";
import type { Item, MediaGroup } from "../types";
import { type Work, worksOf } from "../work";

/** The newest version of the piece a media screen shows, or null when there is none. */
export function shownMedia(data: DepartmentsData, deptId: string, group: MediaGroup, teamId: string | null = null): Item | null {
  if (!data.departments[deptId]) return null;
  const works = worksOf(data, deptId, group, teamId);
  const own = teamId ? works : works.filter((w) => w.job?.from.kind !== "team");
  const pick = (list: Work[]) => {
    const live = list.filter((w) => w.newest.state !== "failed");
    const from = live.length ? live : list;
    return from.reduce<Work | null>((best, w) => (!best || w.newest.updatedAt > best.newest.updatedAt ? w : best), null);
  };
  return (pick(own) ?? pick(works))?.newest ?? null;
}

/** A piece's state, as the screens and the dashboard say it. */
export const MEDIA_STATE_WORD: Record<Item["state"], string> = {
  making: "Being made",
  review: "Waiting for you",
  approved: "Approved",
  commented: "Sent back",
  redo: "Sent back",
  failed: "Not finished",
};

/** The short name of a piece: its brief up to the first colon or full stop (the rest is detail). */
export function mediaTitle(brief: string): string {
  const first = brief.split("\n")[0].trim();
  const cut = first.search(/[:.](\s|$)/);
  const title = cut > 12 ? first.slice(0, cut) : first;
  return title.length > 64 ? `${title.slice(0, 63).trimEnd()}…` : title;
}
