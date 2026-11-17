// The studio canvas, laid out. Pure: items in, cards out.
//
// A job is a row. Each result in it is a card; a card holds every version of that result, newest
// first, so a comment's answer sits next to the picture it answers. A job still being made has
// "ghost" cards for the results not started yet.

import type { Item, ItemState, Job } from "./types";

export type Card = {
  /** The first version's id. */
  group: string;
  /** Newest first. */
  versions: Item[];
  newest: Item;
};

export type JobRow = {
  job: Job;
  cards: Card[];
  /** Results asked for that have no card yet. */
  ghosts: number;
  /** Cards whose newest version waits for the user. */
  waiting: number;
};

const NEWEST_FIRST = (a: Item, b: Item) => b.version - a.version || b.createdAt - a.createdAt;

/** Versions grouped into cards, in the order the results were first made. */
export function cardsOf(items: readonly Item[]): Card[] {
  const groups = new Map<string, Item[]>();
  for (const item of [...items].sort((a, b) => a.createdAt - b.createdAt)) {
    const key = item.group || item.id;
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.entries()].map(([group, list]) => {
    const versions = [...list].sort(NEWEST_FIRST);
    return { group, versions, newest: versions[0] };
  });
}

const OPEN: ReadonlySet<Job["status"]> = new Set(["waiting_approval", "making", "review", "failed"]);

/**
 * One row per job of the department, newest job first; finished and cancelled jobs after the
 * open ones. `itemsByJob` are every item of the department.
 */
export function layoutCanvas(jobs: readonly Job[], items: readonly Item[]): JobRow[] {
  const byJob = new Map<string, Item[]>();
  for (const item of items) {
    const list = byJob.get(item.jobId);
    if (list) list.push(item);
    else byJob.set(item.jobId, [item]);
  }
  const rows = jobs.map((job) => {
    const cards = cardsOf(byJob.get(job.id) ?? []);
    const started = cards.length;
    const ghosts = job.status === "making" ? Math.max(0, job.count - started) : 0;
    return { job, cards, ghosts, waiting: cards.filter((c) => c.newest.state === "review").length };
  });
  return rows.sort((a, b) => Number(OPEN.has(b.job.status)) - Number(OPEN.has(a.job.status)) || b.job.createdAt - a.job.createdAt);
}

/** Every card waiting for the user, oldest first: the review tray. */
export function trayOf(rows: readonly JobRow[]): { job: Job; card: Card }[] {
  return rows
    .flatMap((row) => row.cards.filter((c) => c.newest.state === "review").map((card) => ({ job: row.job, card })))
    .sort((a, b) => a.card.newest.updatedAt - b.card.newest.updatedAt);
}

/** Cards in reading order, for moving the keyboard focus through the canvas. */
export function focusOrder(rows: readonly JobRow[]): Card[] {
  return rows.flatMap((r) => r.cards);
}

export const STATE_WORD: Record<ItemState, string> = {
  making: "Making…",
  review: "Ready for review",
  approved: "Approved",
  commented: "Sent back with a comment",
  redo: "Sent back for a redo",
  failed: "Failed",
};

export const JOB_WORD: Record<Job["status"], string> = {
  waiting_approval: "Waiting for your yes",
  making: "Making",
  review: "Ready for review",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};
