// The one mapping from an agent's state to what its character does and what floats over its
// head. Only the clips that exist today are used (idle, walk, run, sit, talk, wave, phone); when
// new clips arrive, change this table and nothing else.
//
// Pure: no React, Three.js or DOM imports.

import type { AgentState } from "./types";

/** A clip an agent can hold while standing by its desk. */
export type StanceClip = "idle" | "talk" | "wave" | "phone";

export type MarkerKind = "none" | "dots" | "alert" | "question" | "dash";

export type Body = {
  /**
   * True: the agent goes to its desk and stays. Every state keeps its agent at the desk: staff do
   * not roam the floor, they leave it only when the user sits down with them (office/talk).
   */
  atDesk: boolean;
  /** When set, the agent stands beside its desk, facing the room, playing this clip. */
  stance: StanceClip | null;
  /** The marker over the head. */
  marker: MarkerKind;
};

export const STATE_BODY: Record<AgentState, Body> = {
  // Nothing to do right now: still at the desk, ready for the next task.
  idle: { atDesk: true, stance: null, marker: "none" },
  // Head down at the desk (the `sit` clip).
  working: { atDesk: true, stance: null, marker: "dots" },
  // Up from the chair and waving for the user.
  needs_you: { atDesk: true, stance: "wave", marker: "alert" },
  // Up from the chair and on the phone: it cannot go on by itself.
  stuck: { atDesk: true, stance: "phone", marker: "question" },
  // At the desk but not there: seated and still.
  offline: { atDesk: true, stance: null, marker: "dash" },
};

/** The body of a roster entry: its backend state when it has one, else the demo's busy or idle. */
export function bodyFor(agent: { state?: AgentState; status: "busy" | "idle" }): Body {
  return STATE_BODY[agent.state ?? (agent.status === "busy" ? "working" : "idle")];
}
