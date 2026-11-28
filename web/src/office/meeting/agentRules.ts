// The meeting agent's rules on the page (spec meeting-agent), pure: what its tag says, which way it
// turns to an asker, how the chat box reads a line, and what the panel says about asking.

import { brand } from "../../shared/brand";
import { asksAgent, type AskPolicy, FLOOR_MAX_MS, mayAsk, type MeetingView } from "../../shared/net";

/** Words that mean the agent is working (said with the accent); anything else is resting. */
const RESTING = new Set(["", "Ready", "Listening", "Left"]);

/** The tag's state: the words, or "Ready" when it has none; and whether it is busy. */
export function agentTagWords(words: string): { text: string; busy: boolean } {
  const text = words.trim() || "Ready";
  return { text, busy: !RESTING.has(text) };
}

/** Largest turn toward an asker, radians (a third of a half turn): it stays at the table. */
export const TURN_MAX = Math.PI / 3;

/** Signed angle `a - b`, in (-PI, PI]. */
const diff = (a: number, b: number): number => {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
};

/** The yaw from `from` toward `to`, kept within `TURN_MAX` of its own facing. */
export function turnToward(from: { x: number; z: number; yaw: number }, to: { x: number; z: number }): number {
  const want = Math.atan2(to.x - from.x, to.z - from.z);
  const d = Math.max(-TURN_MAX, Math.min(TURN_MAX, diff(want, from.yaw)));
  return from.yaw + d;
}

/** How the chat box sends a line: an ask when it starts with @Name and an agent is in, else a chat line. */
export function lineKind(text: string, view: Pick<MeetingView, "agent"> | null): "ask" | "say" {
  const agent = view?.agent;
  return agent && asksAgent(text, agent.name) ? "ask" : "say";
}

/** May I ask the agent now? */
export function canAsk(view: Pick<MeetingView, "agent" | "askPolicy" | "hostId"> | null, me: string | null): boolean {
  return !!view?.agent && !!me && (view.askPolicy === "everyone" || view.hostId === me);
}

/** The chat box's hint. */
export function chatHint(view: Pick<MeetingView, "agent" | "askPolicy" | "hostId"> | null, me: string | null, hostName: string): string {
  const agent = view?.agent;
  if (!agent) return "Message everyone in the meeting";
  if (canAsk(view, me)) return `Message everyone, or @${agent.name} to ask`;
  return `Message everyone · only ${hostName} can ask ${agent.name}`;
}

/** The "Who can ask" choice in words. */
export const policyLine = (policy: AskPolicy, agentName: string): string =>
  policy === "everyone" ? `Anyone in the meeting can ask ${agentName} with @${agentName}.` : `Only you can ask ${agentName}. Others' asks are turned away with a note.`;

/** The @-completion: when the line is just "@" plus the start of the agent's name, the full mention. */
export function mentionFor(text: string, agentName: string | null): string | null {
  if (!agentName) return null;
  const m = /^@(\S*)$/.exec(text);
  if (!m) return null;
  return agentName.toLowerCase().startsWith(m[1].toLowerCase()) && m[1].length < agentName.length + 1 ? `@${agentName} ` : null;
}

// --- Voice (spec meeting-agent-voice) ---------------------------------------------------------

/**
 * The agent's own colour: its tag while it listens and speaks, and the rim of whoever holds the
 * floor. Nobody else has it (`personColour` leaves it out).
 */
export const AGENT_COLOUR = brand.purple;

/** The words the host's page sends while the agent speaks and thinks out loud. */
export const SPEAKING = "Speaking";
export const THINKING = "Thinking";
/** The host's page is opening the agent's voice (it can take a few seconds), or could not. */
export const CONNECTING = "Connecting";
export const UNREACHABLE = "Couldn't connect";

export type AgentTagState = { text: string; state: "listening" | "speaking" | "thinking" | "busy" | "rest" };

/**
 * What the agent's tag says. Everyone works out "Listening" from the floor (so it shows at once);
 * the host's page sends the rest in words ("Speaking", "Thinking", "Putting up a timeline").
 */
export function agentTagState(words: string, listeningTo: string | null): AgentTagState {
  if (listeningTo) return { text: `Listening to ${listeningTo}`, state: "listening" };
  const w = agentTagWords(words);
  if (w.text === SPEAKING) return { text: w.text, state: "speaking" };
  if (w.text === THINKING) return { text: w.text, state: "thinking" };
  return { text: w.text, state: w.busy ? "busy" : "rest" };
}

/** The meeting voice's state on the host's page. */
export type VoicePhase = "off" | "connecting" | "listening" | "thinking" | "speaking" | "failed";

/**
 * The words the host's page sends for its agent: speaking out loud wins, then the session's own
 * words while it works ("Putting up a timeline"), else "Thinking" while the voice waits on it.
 */
export function hostAgentWords(voice: VoicePhase, session: { words: string; busy: boolean }, holding = false): string {
  if (voice === "speaking") return SPEAKING;
  if (voice === "thinking") return session.busy && session.words ? session.words : THINKING;
  if (voice === "failed") return UNREACHABLE;
  // Opening while someone holds the floor (a warm session opens quietly).
  if (voice === "connecting" && holding) return CONNECTING;
  return session.words;
}

/** The hint over the dock while seated with an agent in: what holding T does now. */
export type VoiceHint =
  | { kind: "ready"; agent: string }
  | { kind: "holding"; agent: string; secondsLeft: number | null }
  | { kind: "connecting"; agent: string }
  | { kind: "failed"; agent: string }
  | { kind: "busy"; agent: string; who: string; id: string }
  | { kind: "speaking"; agent: string }
  | { kind: "thinking"; agent: string; words: string }
  | { kind: "no-voice"; agent: string }
  | { kind: "policy"; agent: string; host: string };

/** The last few seconds of a hold count down. */
export const FLOOR_WARN_MS = 10_000;

export function voiceHint(i: {
  view: Pick<MeetingView, "agent" | "askPolicy" | "hostId"> & { endingAt?: number | null } | null;
  me: string | null;
  seated: boolean;
  floor: string | null;
  heldSince: number | null;
  now: number;
  nameOf: (id: string) => string;
}): VoiceHint | null {
  const agent = i.view?.agent;
  // Ended, the agent is writing the notes: nothing more to ask (meeting-notes).
  if (!i.view || !agent || !i.seated || !i.me || (i.view.endingAt ?? null) !== null) return null;
  const name = agent.name;
  if (i.floor === i.me) {
    if (agent.words === CONNECTING) return { kind: "connecting", agent: name };
    if (agent.words === UNREACHABLE) return { kind: "failed", agent: name };
    const left = i.heldSince === null ? null : FLOOR_MAX_MS - (i.now - i.heldSince);
    return { kind: "holding", agent: name, secondsLeft: left !== null && left <= FLOOR_WARN_MS ? Math.max(0, Math.ceil(left / 1000)) : null };
  }
  if (i.floor) return { kind: "busy", agent: name, who: i.nameOf(i.floor), id: i.floor };
  if (!agent.voice) return { kind: "no-voice", agent: name };
  if (!mayAsk(i.view.askPolicy, i.view.hostId, i.me)) return { kind: "policy", agent: name, host: i.nameOf(i.view.hostId) };
  if (agent.words === UNREACHABLE) return { kind: "failed", agent: name };
  const tag = agentTagState(agent.words, null);
  if (tag.state === "speaking") return { kind: "speaking", agent: name };
  if (tag.state === "thinking" || tag.state === "busy") return { kind: "thinking", agent: name, words: tag.text };
  return { kind: "ready", agent: name };
}

/** The hint in words (the HUD draws the key and the colour round it). */
export function voiceHintWords(h: VoiceHint): { lead: string; rest: string } {
  switch (h.kind) {
    case "ready":
      return { lead: `Hold to ask ${h.agent}`, rest: "Let go when you're done" };
    case "holding":
      return { lead: `${h.agent} is listening`, rest: h.secondsLeft !== null ? `${h.secondsLeft} s left` : "Let go when you're done" };
    case "connecting":
      return { lead: `Connecting to ${h.agent}…`, rest: "Keep holding, it hears you once it's up" };
    case "failed":
      return { lead: `Couldn't reach ${h.agent}'s voice`, rest: "Hold again to retry, or type in the chat" };
    case "busy":
      return { lead: `${h.who} is talking to ${h.agent}`, rest: "" };
    case "speaking":
      return { lead: `${h.agent} is speaking`, rest: "Hold to cut in" };
    case "thinking":
      return { lead: h.words === THINKING ? `${h.agent} is thinking` : `${h.agent}: ${h.words}`, rest: "Hold to ask again" };
    case "no-voice":
      return { lead: "Agent voice needs a Gemini key in the host's Settings", rest: `Type @${h.agent} in the chat` };
    case "policy":
      return { lead: `Only ${h.host} can ask ${h.agent} in this meeting`, rest: "" };
  }
}

/** The key does something now (the HUD draws the key only then). */
export const holdable = (h: VoiceHint): boolean => h.kind === "ready" || h.kind === "holding" || h.kind === "connecting" || h.kind === "failed" || h.kind === "speaking" || h.kind === "thinking";
