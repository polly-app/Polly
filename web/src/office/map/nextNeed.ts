// "Whoever needs me next": the agents with something in Needs you, oldest ask first, and which
// one comes after the one just visited. Pure: no React, Three.js, DOM or store imports.

export type NeedLike = { id: string; agentId: string; createdAt: number };

/** One stop of the walk: an agent and its oldest ask. */
export type NeedStop = { agentId: string; approvalId: string; createdAt: number };

/**
 * The stops in order: each agent once, at its oldest ask, oldest first. Asks made at the same
 * moment keep a fixed order (by ask id), so the walk never shuffles.
 */
export function orderedNeeds(asks: readonly NeedLike[]): NeedStop[] {
  const sorted = [...asks].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seen = new Set<string>();
  const stops: NeedStop[] = [];
  for (const ask of sorted) {
    if (seen.has(ask.agentId)) continue;
    seen.add(ask.agentId);
    stops.push({ agentId: ask.agentId, approvalId: ask.id, createdAt: ask.createdAt });
  }
  return stops;
}

/**
 * The stop after `current`, wrapping to the first after the last. With no `current` it is the
 * first (the oldest). If the stop just visited has been answered since, the walk goes on from
 * where it was: the first stop made after it, or back to the first. Null when nothing needs the user.
 */
export function nextAfter(current: NeedStop | null, stops: readonly NeedStop[]): NeedStop | null {
  if (stops.length === 0) return null;
  if (!current) return stops[0];
  const i = stops.findIndex((s) => s.agentId === current.agentId);
  if (i >= 0) return stops[(i + 1) % stops.length];
  return stops.find((s) => s.createdAt > current.createdAt) ?? stops[0];
}
