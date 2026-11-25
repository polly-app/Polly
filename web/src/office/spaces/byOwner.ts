// An owner's spaces (an agent's, a team's or a department's) out of everything the store holds:
// the main one first, then the most recently updated. Pure.

import type { SpaceMeta } from "./types";

type Spaces = Readonly<Record<string, SpaceMeta>> | readonly SpaceMeta[];

const all = (spaces: Spaces): readonly SpaceMeta[] => (Array.isArray(spaces) ? spaces : Object.values(spaces));

/** The owner's spaces: the main one first, then the most recently updated. */
export function spacesOf(spaces: Spaces, ownerId: string): SpaceMeta[] {
  return all(spaces)
    .filter((s) => s.ownerId === ownerId)
    .sort((a, b) => (a.main === b.main ? b.updatedAt - a.updatedAt : a.main ? -1 : 1));
}

/** The owner's main space, or null when it keeps none. With none marked (a moment between two
 *  events), the oldest, as the backend would pick. */
export function mainSpace(spaces: Spaces, ownerId: string | null | undefined): SpaceMeta | null {
  if (!ownerId) return null;
  const owned = spacesOf(spaces, ownerId);
  return owned.find((s) => s.main) ?? owned.reduce<SpaceMeta | null>((old, s) => (!old || s.createdAt < old.createdAt ? s : old), null);
}

/** The most spaces one owner may keep (backend `SPACES_PER_OWNER`). */
export const SPACES_PER_OWNER = 12;
