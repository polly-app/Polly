// Records of spaces, as the backend sends them (backend/src/polly_backend/spaces/models.py).
// Pure types: no React, Three.js or DOM imports.

/** `agent`: one agent's own space. `group`: a team's or a department's, kept by all of them. */
export type SpaceKind = "agent" | "group";

/** A number that matters, marked in the page with `data-stat`. */
export type Highlight = { label: string; value: string };

export type SpaceChange = { version: number; at: number; by: string; note: string };

/** What the office knows about a space without its page. Its id is its owner's id. */
export type SpaceMeta = {
  id: string;
  kind: SpaceKind;
  ownerId: string;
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
