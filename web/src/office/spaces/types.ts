// Records of spaces, as the backend sends them (backend/src/polly_backend/spaces/models.py).
// Pure types: no React, Three.js or DOM imports.

/** `agent`: one agent's own space. `group`: a team's or a department's, kept by all of them. */
export type SpaceKind = "agent" | "group";

/** A number that matters, marked in the page with `data-stat`. */
export type Highlight = { label: string; value: string };

export type SpaceChange = { version: number; at: number; by: string; note: string };

/** What the office knows about a space without its page. An owner (an agent, a team or a
 *  department) may keep several; spaces made before that have the owner's id as their own, newer
 *  ones `<owner id>-<6 hex>`. Find an owner's with `spacesOf` and `mainSpace` (byOwner.ts). */
export type SpaceMeta = {
  id: string;
  kind: SpaceKind;
  ownerId: string;
  /** The owner's main space: exactly one per owner, what the screens and the chat show for it. */
  main: boolean;
  title: string;
  summary: string;
  highlights: Highlight[];
  version: number;
  /** Seconds since the epoch, as the backend keeps time. */
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
  size: number;
  /** Newest first. */
  history: SpaceChange[];
};

/** Saved state: what the user typed, ticked or picked in the page (`Polly.state`). */
export type SpaceState = Record<string, unknown>;

export type Space = SpaceMeta & { html: string; state: SpaceState };

/** Screen key (`hq:L3-S1`) to a space id, or "" for nothing. A key not in it is automatic. */
export type ScreenChoices = Record<string, string>;
