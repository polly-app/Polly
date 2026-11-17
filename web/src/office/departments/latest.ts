// The newest version of each result, in the order the results were first made. Pure.

import type { Item } from "./types";

export function latestOf(items: readonly Item[]): Item[] {
  const best = new Map<string, Item>();
  for (const item of [...items].sort((a, b) => a.createdAt - b.createdAt)) {
    const key = item.group || item.id;
    const seen = best.get(key);
    if (!seen || item.version > seen.version) best.set(key, item);
  }
  return [...best.values()];
}
