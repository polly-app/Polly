// Small pure rules the LiveKit session applies every hearing tick (tested; no LiveKit imports).

import type { PeerHearing } from "./hearing";

/** Camera bubbles at most at once: the nearest ones win. */
export const CAMERA_CAP = 8;
/** A gain change takes this long from 0 to 1, so volume never clicks. */
export const GAIN_EASE_MS = 150;

/** Moves `current` toward `target` by at most `dtMs / GAIN_EASE_MS`. */
export function easeGain(current: number, target: number, dtMs: number): number {
  const step = Math.max(0, dtMs) / GAIN_EASE_MS;
  return Math.abs(target - current) <= step ? target : current + Math.sign(target - current) * step;
}

/**
 * The camera publications to subscribe: peers whose bubble may show (`camera`) and who publish a
 * camera (`available`), nearest first, at most `cap`.
 */
export function pickCameras(peers: readonly PeerHearing[], available: ReadonlySet<string>, cap = CAMERA_CAP): Set<string> {
  return new Set(
    peers
      .filter((p) => p.camera && available.has(p.id))
      .sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1))
      .slice(0, cap)
      .map((p) => p.id),
  );
}

/**
 * Agent voice and the office mic share the page's microphone. While agent voice is on, the office
 * mic is muted; when it ends, the mic goes back to what it was. A mute toggle in between changes
 * what it goes back to.
 */
export type AgentMute = { muted: boolean; saved: boolean | null };

export function agentMuteStep(s: AgentMute, agentActive: boolean): AgentMute {
  if (agentActive && s.saved === null) return { muted: true, saved: s.muted };
  if (!agentActive && s.saved !== null) return { muted: s.saved, saved: null };
  return s;
}

/** The person toggles mute: while agent voice holds the mic, only the restore value changes. */
export function toggleMute(s: AgentMute): AgentMute {
  return s.saved !== null ? { muted: true, saved: !s.saved } : { muted: !s.muted, saved: null };
}

/** Agent voice is using the mic in these states (`off` and `error` leave it free). */
export const agentHoldsMic = (status: string): boolean => status !== "off" && status !== "error";

/**
 * The office mic is live: unmuted, or held open by the agent floor (spec meeting-agent-voice).
 * While I hold the floor my voice must reach the room; letting go goes back to my own choice, and
 * a mute toggle during the hold changes that choice.
 */
export const micLive = (s: AgentMute, holdingFloor: boolean): boolean => holdingFloor || !s.muted;

/** The Chief's voice mutes the office mic, except seated in a meeting, where the agent floor rules the mic. */
export const agentVoiceMutes = (status: string, inMeetingSeat: boolean): boolean => agentHoldsMic(status) && !inMeetingSeat;
