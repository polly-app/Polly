// Where an agent's changes to a space show in its chat: one card per turn (a user message and
// what came after it), for the newest change in that turn, after the last thing said or done
// before it. With no times (the demo's plain messages), the newest change goes at the end. Pure.

import type { ChatBlock as Block } from "../hub/chat/agui";
import type { SpaceMeta } from "./types";

export type SpaceCardBlock = {
  kind: "space";
  id: string;
  spaceId: string;
  title: string;
  version: number;
  note: string;
  /** The space was made in this turn (its first version). */
  made: boolean;
  ts: number;
};

/** Both units in use (seconds from the backend, milliseconds in the page) as milliseconds. */
const ms = (t: number) => (t > 1e12 ? t : t * 1000);

const timeOf = (b: Block): number => (b.kind === "steps" ? ms(b.steps[b.steps.length - 1]?.activity.ts ?? 0) : b.kind === "card" ? ms(b.step.activity.ts) : ms(b.ts));

type Change = { spaceId: string; title: string; version: number; note: string; at: number };

/** The changes `agentId` made to any of `spaces`, oldest first. */
export function changesBy(agentId: string, spaces: readonly SpaceMeta[]): Change[] {
  const out: Change[] = [];
  for (const s of spaces) for (const c of s.history) if (c.by === agentId) out.push({ spaceId: s.id, title: s.title, version: c.version, note: c.note, at: ms(c.at) });
  return out.sort((a, b) => a.at - b.at);
}

const card = (c: Change, made: boolean): SpaceCardBlock => ({ kind: "space", id: `space-${c.spaceId}-${c.version}`, spaceId: c.spaceId, title: c.title, version: c.version, note: c.note, made, ts: c.at });

export function withSpaceCards(list: readonly Block[], changes: readonly Change[], live: boolean): (Block | SpaceCardBlock)[] {
  if (changes.length === 0) return [...list];
  if (!live) {
    const newest = changes[changes.length - 1];
    return [...list, card(newest, newest.version === 1)];
  }
  const start = list.length ? timeOf(list[0]) : Infinity;
  // The turn of each block: how many user messages came at or before it.
  const turnAt: number[] = [];
  let turn = 0;
  for (const b of list) {
    if (b.kind === "user") turn += 1;
    turnAt.push(turn);
  }
  // Newest change per turn and space, with where it goes.
  const picked = new Map<string, { change: Change; made: boolean; after: number }>();
  for (const c of changes) {
    if (c.at < start) continue;
    let after = -1;
    for (let i = 0; i < list.length; i++) if (timeOf(list[i]) <= c.at) after = i;
    if (after < 0) continue;
    const key = `${turnAt[after]}:${c.spaceId}`;
    const was = picked.get(key);
    picked.set(key, { change: c, made: (was?.made ?? false) || c.version === 1, after: Math.max(after, was?.after ?? -1) });
  }
  const at = new Map<number, SpaceCardBlock[]>();
  for (const p of picked.values()) {
    // Within its turn, after the last block of the turn that came before the change.
    let after = p.after;
    while (after + 1 < list.length && turnAt[after + 1] === turnAt[p.after] && timeOf(list[after + 1]) <= p.change.at) after += 1;
    const cards = at.get(after) ?? [];
    cards.push(card(p.change, p.made));
    at.set(after, cards);
  }
  const out: (Block | SpaceCardBlock)[] = [];
  list.forEach((b, i) => {
    out.push(b);
    for (const c of at.get(i) ?? []) out.push(c);
  });
  return out;
}
