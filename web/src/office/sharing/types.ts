// Share links on the wire (the backend's `sharing/models.py`).

import type { Banner } from "../hub/contract";
import type { Hired, Template } from "../marketplace/types";

export type SkillChoice = { name: string; description: string; everyone: boolean; files: number };

/** What a link carries: the agent's part, its apps by name, its schedules and skills. */
export type SharedPackage = {
  format: "polly-agent";
  version: 1;
  sharedAt: number;
  agent: { name: string; title: string; look: string; banner: Banner; profile: { summary: string }; instructions: string; starters: string[] };
  apps: { app: string; level: "read" | "write"; why: string }[];
  schedules: { name: string; message: string }[];
  skills: { name: string; description: string; files: Record<string, string> }[];
};

/** An agent's share sheet: its link, if it has one, and what a link carries now. */
export type ShareState = {
  link: string | null;
  createdAt: number;
  updatedAt: number;
  package: SharedPackage;
  skills: SkillChoice[];
  chosen: string[];
  leftOut: string[];
};

export type OpenedSkill = { name: string; description: string; files: number; taken: boolean };

/** A link, opened for review before adding the agent. */
export type OpenedShare = {
  id: string;
  link: string;
  createdAt: number;
  updatedAt: number;
  template: Template;
  instructions: string;
  skills: OpenedSkill[];
  droppedSchedules: number;
};

export type AddedShared = Hired & { skills: string[] };

/** The id in a share link (`https://…/a/<id>`, `polly://agent/<id>`), or a bare id; else null.
 *  The same rule as the backend's `share_id`. */
export function shareIdOf(link: string): string | null {
  const text = link.trim();
  const m = /\/a\/([A-Za-z0-9_-]{22})(?:[/?#]|$)/.exec(text) ?? /^polly:\/\/agent\/([A-Za-z0-9_-]{22})\/?$/.exec(text);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{22}$/.test(text) ? text : null;
}
