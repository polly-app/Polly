// The Floor_Cache: which built floors stay mounted after a ride leaves them. A pure LRU over
// floor keys (`floorKey(level, seed, theme)`) with a byte budget from the Texture_Memory_Estimate;
// the Current_Floor and the Lobby are pinned. No React, Three.js or DOM imports.

import { floorKey } from "./floorKey";
import { isOfficeLevel } from "./officeLevels";
import type { Theme } from "./themes";

export type FloorKey = string;
/** `order` runs from the least to the most recently visited; `bytes` is each floor's estimate. */
export type CacheState = { order: FloorKey[]; bytes: Record<FloorKey, number> };

export const EMPTY_CACHE: CacheState = { order: [], bytes: {} };

/** Budget of floor texture memory kept mounted: about four office floors. */
export const FLOOR_CACHE_BUDGET = 256 * 1024 * 1024;

/** Marks `key` as visited now (moves it to the end) with its byte estimate. */
export function touch(s: CacheState, key: FloorKey, bytes: number): CacheState {
  return { order: [...s.order.filter((k) => k !== key), key], bytes: { ...s.bytes, [key]: Math.max(0, bytes) } };
}

/** Total bytes held. */
export const totalBytes = (s: CacheState): number => s.order.reduce((n, k) => n + (s.bytes[k] ?? 0), 0);

/**
 * Releases the least recently visited unpinned floors until the total is within `budgetBytes`
 * (or only pinned floors remain). Returns the new state and the released keys, oldest first.
 */
export function evict(s: CacheState, budgetBytes: number, pinned: ReadonlySet<FloorKey>): { state: CacheState; released: FloorKey[] } {
  const order = [...s.order];
  const bytes = { ...s.bytes };
  const released: FloorKey[] = [];
  let total = totalBytes(s);
  while (total > budgetBytes) {
    const i = order.findIndex((k) => !pinned.has(k));
    if (i < 0) break;
    const [k] = order.splice(i, 1);
    total -= bytes[k] ?? 0;
    delete bytes[k];
    released.push(k);
  }
  return { state: { order, bytes }, released };
}

/** Drops every key that `keep` rejects (a theme or seed change makes old keys useless). */
export function retain(s: CacheState, keep: (key: FloorKey) => boolean): CacheState {
  const order = s.order.filter(keep);
  return { order, bytes: Object.fromEntries(order.map((k) => [k, s.bytes[k] ?? 0])) };
}

/**
 * The Texture_Memory_Estimate of one mounted floor: what it uploads of its own (the contact-shade
 * canvas at 1024 px with mips, and the CEO office's 2048 x 1024 Wall_Screen) plus an allowance for
 * the agents' instances and per-floor buffers. Shared materials and textures are not counted.
 */
export function floorBytes(level: number): number {
  const mip = 4 / 3;
  const shade = 1024 * 1024 * 4 * mip;
  const screen = level === 27 ? 2048 * 1024 * 4 * mip : 0;
  const agents = isOfficeLevel(level) ? 48 * 1024 * 1024 : level === 0 ? 8 * 1024 * 1024 : 0;
  return Math.round(shade + screen + agents);
}

/** The level of a floor key (`level:seed:theme` or `level:theme`, after a building prefix `id|`). */
export const levelOfKey = (key: FloorKey): number => Number(key.slice(key.lastIndexOf("|") + 1).split(":")[0]);

/**
 * The floors to keep mounted, least recently visited first: the cache after visiting the current
 * floor (and the ride's destination), trimmed to the budget with the current floor, the lobby
 * and the destination pinned. Keys of another theme or seed, and an Amenity floor that is no
 * longer listed, are dropped.
 */
export function cachedFloors(
  prev: CacheState,
  at: { level: number; seed: number; theme: Theme; pending: number | null; listed: (level: number) => boolean },
): CacheState {
  const current = floorKey(at.level, at.seed, at.theme);
  const valid = (k: FloorKey) => {
    const l = levelOfKey(k);
    return k === floorKey(l, at.seed, at.theme) && at.listed(l);
  };
  let state = retain(prev, valid);
  const pendingKey = at.pending === null ? null : floorKey(at.pending, at.seed, at.theme);
  if (pendingKey !== null && at.pending !== null) state = touch(state, pendingKey, floorBytes(at.pending));
  state = touch(state, current, floorBytes(at.level));
  const pinned = new Set([current, floorKey(0, at.seed, at.theme), ...(pendingKey ? [pendingKey] : [])]);
  return evict(state, FLOOR_CACHE_BUDGET, pinned).state;
}
