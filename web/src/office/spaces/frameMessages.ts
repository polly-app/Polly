// What a space's frame may tell Polly: only its saved state, `{type: "polly.space.state", state}`,
// and only from that frame's own window. Anything else is ignored. Pure.

import type { SpaceState } from "./types";

/** The most a page may save (the backend refuses more). */
export const STATE_LIMIT = 64_000;

type Source = { source: unknown; data: unknown };

/** The state in a message from `frame` (its window), when well formed and small enough; else null. */
export function readStateMessage(event: Source, frame: { contentWindow: unknown } | null): SpaceState | null {
  if (!frame || !frame.contentWindow || event.source !== frame.contentWindow) return null;
  const data = event.data as { type?: unknown; state?: unknown } | null;
  if (!data || typeof data !== "object" || data.type !== "polly.space.state") return null;
  const state = data.state;
  if (!state || typeof state !== "object" || Array.isArray(state)) return null;
  let size: number;
  try {
    size = JSON.stringify(state).length;
  } catch {
    return null;
  }
  return size <= STATE_LIMIT ? (state as SpaceState) : null;
}
