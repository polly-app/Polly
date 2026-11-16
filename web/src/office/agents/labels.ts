// Words and colours for agent states and harnesses, shared by the flat screens and the 3D office.

import { brand } from "../../shared/brand";
import { HARNESS_COLORS, type Harness } from "../characters/appearance";
import type { AgentState } from "./types";

export const STATE_LABEL: Record<AgentState, string> = {
  idle: "Idle",
  working: "Working",
  needs_you: "Needs you",
  stuck: "Stuck",
  offline: "Offline",
};

/** Backend harness ids that are spelled differently in the office's own list. */
const HARNESS_ALIAS: Record<string, Harness> = { gemini: "gemini-cli" };

/** The colour of a harness badge; white for a harness the office has no colour for. */
export function harnessColor(id: string): string {
  const known = (HARNESS_ALIAS[id] ?? id) as Harness;
  return HARNESS_COLORS[known] ?? brand.white;
}
