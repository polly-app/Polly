// The kinds of work and the groups they show in (editors, wall screens). Pure.
//
//   poster (and an old `image`)  → Posters
//   video, clip                  → Video
//   design                       → Designs (the UI Studio)
//
// The Media Studio once made sounds and small games too; items of those kinds saved before are in
// no group, so no list, screen or count shows them.

import type { DepartmentsData } from "./departmentState";
import type { Item, ItemKind, Job, MediaGroup, RenderProgress, WorkGroup } from "./types";

/** The Media Studio's groups, in tab and wall order. */
export const GROUPS: readonly MediaGroup[] = ["video", "posters"];

export const GROUP_WORD: Record<WorkGroup, { title: string; one: string; many: string }> = {
  video: { title: "Video", one: "video", many: "videos" },
  posters: { title: "Posters", one: "poster", many: "posters" },
  designs: { title: "Designs", one: "design", many: "designs" },
};

/** What a new job of a group makes (video jobs make videos; clips come from a source video). */
export const GROUP_KIND: Record<WorkGroup, ItemKind> = { video: "video", posters: "poster", designs: "design" };

export const KIND_WORD: Record<ItemKind, string> = { poster: "poster", image: "picture", video: "video", clip: "clip", audio: "sound", game: "game", design: "design" };

/** An old `image` is a poster with one frame. */
export const normalKind = (kind: ItemKind): Exclude<ItemKind, "image"> => (kind === "image" ? "poster" : kind);

/** The group a kind of work shows in, or null for a kind no longer made (an old sound or game). */
export function groupOf(kind: ItemKind): WorkGroup | null {
  switch (normalKind(kind)) {
    case "video":
    case "clip":
      return "video";
    case "design":
      return "designs";
    case "poster":
      return "posters";
    default:
      return null;
  }
}

/** Whether the item plays over time (a moment can be picked on it). */
export const isTimed = (kind: ItemKind): boolean => groupOf(kind) === "video";

/** One result and its versions, newest first. */
export type Work = { group: string; newest: Item; versions: Item[]; job: Job | undefined };

/** Whether a job is the team's (its work shows on the team's floor); every job when `teamId` is null. */
export const ofTeam = (job: Job | undefined, teamId: string | null | undefined): boolean =>
  !teamId || (job?.from.kind === "team" && job.from.id === teamId);

/** Whether a result was archived (every version carries the time). */
export const isArchived = (item: Item): boolean => item.archivedAt != null;

/** Which results a list shows: the live ones (the default), only the archived ones, or both. */
export type ArchivedFilter = "hide" | "only" | "all";

/**
 * A department's results in one group (only a team's, given `teamId`): each result with its
 * versions, newest work first. Archived results are left out unless `archived` asks for them.
 */
export function worksOf(data: DepartmentsData, deptId: string, group: WorkGroup, teamId: string | null = null, archived: ArchivedFilter = "hide"): Work[] {
  const byGroup = new Map<string, Item[]>();
  for (const item of Object.values(data.items)) {
    if (item.departmentId !== deptId || groupOf(item.kind) !== group) continue;
    if (!ofTeam(data.jobs[item.jobId], teamId)) continue;
    const key = item.group || item.id;
    const list = byGroup.get(key);
    if (list) list.push(item);
    else byGroup.set(key, [item]);
  }
  const works = [...byGroup.entries()]
    .map(([key, list]) => {
      const versions = [...list].sort((a, b) => b.version - a.version);
      return { group: key, newest: versions[0], versions, job: data.jobs[versions[0].jobId] };
    })
    // A result is archived when its newest version is (a version made after that brings it back).
    .filter((w) => archived === "all" || isArchived(w.newest) === (archived === "only"));
  // Waiting for the user first, then being made, then the rest; newest first inside each.
  const rank = (w: Work) => (w.newest.state === "review" ? 0 : w.newest.state === "making" ? 1 : w.newest.state === "failed" ? 2 : 3);
  return works.sort((a, b) => rank(a) - rank(b) || b.newest.updatedAt - a.newest.updatedAt);
}

/** How many results in each group wait for the user. */
export function waitingByGroup(data: DepartmentsData, deptId: string): Record<MediaGroup, number> {
  const out: Record<MediaGroup, number> = { video: 0, posters: 0 };
  for (const g of GROUPS) out[g] = worksOf(data, deptId, g).filter((w) => w.newest.state === "review").length;
  return out;
}

export const STAGE_WORD: Record<RenderProgress["stage"], string> = {
  check: "Checking",
  stills: "Taking stills",
  render: "Rendering",
  file_checks: "Checking the file",
};

/** "0:04", "1:12.5" (tenths only when asked). */
export function clock(seconds: number, tenths = false): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const whole = tenths ? rest.toFixed(1).padStart(4, "0") : String(Math.floor(rest)).padStart(2, "0");
  return `${m}:${whole}`;
}

/** "00:00:01:12": hours, minutes, seconds and frames. */
export function timecode(t: number, fps: number): string {
  const total = Math.max(0, Math.round(t * fps));
  const f = total % fps;
  const s = Math.floor(total / fps);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}:${two(f)}`;
}
