// The kinds of work and the four groups they show in (editors, wall screens). Pure.
//
//   poster (and an old `image`)  → Posters
//   video, clip                  → Video
//   audio                        → Audio
//   game                         → Games

import type { DepartmentsData } from "./departmentState";
import type { Item, ItemKind, Job, MediaGroup, RenderProgress, WorkGroup } from "./types";

/** The Media Studio's groups, in tab and wall order. */
export const GROUPS: readonly MediaGroup[] = ["video", "posters", "audio", "games"];

export const GROUP_WORD: Record<WorkGroup, { title: string; one: string; many: string }> = {
  video: { title: "Video", one: "video", many: "videos" },
  posters: { title: "Posters", one: "poster", many: "posters" },
  audio: { title: "Audio", one: "sound", many: "sounds" },
  games: { title: "Games", one: "game", many: "games" },
  designs: { title: "Designs", one: "design", many: "designs" },
};

/** What a new job of a group makes (video jobs make videos; clips come from a source video). */
export const GROUP_KIND: Record<WorkGroup, ItemKind> = { video: "video", posters: "poster", audio: "audio", games: "game", designs: "design" };

export const KIND_WORD: Record<ItemKind, string> = { poster: "poster", image: "picture", video: "video", clip: "clip", audio: "sound", game: "game", design: "design" };

/** An old `image` is a poster with one frame. */
export const normalKind = (kind: ItemKind): Exclude<ItemKind, "image"> => (kind === "image" ? "poster" : kind);

export function groupOf(kind: ItemKind): WorkGroup {
  switch (normalKind(kind)) {
    case "video":
    case "clip":
      return "video";
    case "audio":
      return "audio";
    case "game":
      return "games";
    case "design":
      return "designs";
    default:
      return "posters";
  }
}

/** Whether the item plays over time (a moment can be picked on it). */
export const isTimed = (kind: ItemKind): boolean => groupOf(kind) === "video" || groupOf(kind) === "audio";

/** One result and its versions, newest first. */
export type Work = { group: string; newest: Item; versions: Item[]; job: Job | undefined };

/** Whether a job is the team's (its work shows on the team's floor); every job when `teamId` is null. */
export const ofTeam = (job: Job | undefined, teamId: string | null | undefined): boolean =>
  !teamId || (job?.from.kind === "team" && job.from.id === teamId);

/** A department's results in one group (only a team's, given `teamId`): each result with its versions, newest work first. */
export function worksOf(data: DepartmentsData, deptId: string, group: WorkGroup, teamId: string | null = null): Work[] {
  const byGroup = new Map<string, Item[]>();
  for (const item of Object.values(data.items)) {
    if (item.departmentId !== deptId || groupOf(item.kind) !== group) continue;
    if (!ofTeam(data.jobs[item.jobId], teamId)) continue;
    const key = item.group || item.id;
    const list = byGroup.get(key);
    if (list) list.push(item);
    else byGroup.set(key, [item]);
  }
  const works = [...byGroup.entries()].map(([key, list]) => {
    const versions = [...list].sort((a, b) => b.version - a.version);
    return { group: key, newest: versions[0], versions, job: data.jobs[versions[0].jobId] };
  });
  // Waiting for the user first, then being made, then the rest; newest first inside each.
  const rank = (w: Work) => (w.newest.state === "review" ? 0 : w.newest.state === "making" ? 1 : w.newest.state === "failed" ? 2 : 3);
  return works.sort((a, b) => rank(a) - rank(b) || b.newest.updatedAt - a.newest.updatedAt);
}

/** What a wall screen shows for one group. */
export type GroupSummary = {
  making: { item: Item; progress: RenderProgress | null }[];
  waiting: Item[];
  newest: Item | null;
};

export function groupSummary(data: DepartmentsData, deptId: string, group: WorkGroup, teamId: string | null = null): GroupSummary {
  const works = worksOf(data, deptId, group, teamId);
  const making = works.filter((w) => w.newest.state === "making").map((w) => ({ item: w.newest, progress: data.progress[w.newest.id] ?? null }));
  const waiting = works.filter((w) => w.newest.state === "review").map((w) => w.newest);
  const done = works.filter((w) => w.newest.state === "approved" || w.newest.state === "review").sort((a, b) => b.newest.updatedAt - a.newest.updatedAt);
  return { making, waiting, newest: done[0]?.newest ?? null };
}

/** How many results in each group wait for the user. */
export function waitingByGroup(data: DepartmentsData, deptId: string): Record<MediaGroup, number> {
  const out: Record<MediaGroup, number> = { video: 0, posters: 0, audio: 0, games: 0 };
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
