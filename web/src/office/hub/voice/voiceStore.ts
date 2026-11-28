// The voice call, for the voice card, the office bar, the call line and the Talk buttons
// (voice mode). One call at a time, with one agent.

import { useSyncExternalStore } from "react";
import { agentGender } from "../avatars";
import { hubStore } from "../hubStore";
import { spokenWords, wordsOf } from "./captionClock";
import { startVoice, type VoiceAsk, type VoiceEvent, type VoiceLine, type WorkLine } from "./voiceClient";

export type VoiceStatus = "off" | "connecting" | "listening" | "thinking" | "speaking" | "error";

export type Caption = { role: "you" | "agent"; text: string; final: boolean };

export type VoiceState = {
  status: VoiceStatus;
  agentId: string | null;
  agentName: string;
  /** When the call was answered (ms), for the call time. */
  startedAt: number | null;
  /** Who is speaking now. */
  speaker: "you" | "agent" | "";
  /** The current turn's words only. */
  caption: Caption | null;
  work: WorkLine | null;
  ask: VoiceAsk | null;
  micMuted: boolean;
  voiceMuted: boolean;
  collapsed: boolean;
  /** Set with `error`: `no_key`, `no_backend`, `mic`, `failed`, `dropped`. */
  errorCode: string;
  error: string;
};

const OFF: VoiceState = {
  status: "off",
  agentId: null,
  agentName: "",
  startedAt: null,
  speaker: "",
  caption: null,
  work: null,
  ask: null,
  micMuted: false,
  voiceMuted: false,
  collapsed: false,
  errorCode: "",
  error: "",
};

let state: VoiceState = OFF;
let line: VoiceLine | null = null;
/** Guards against a slow start finishing after the user already hung up or started another. */
let session = 0;
let talkAt = 0;
const listeners = new Set<() => void>();
/** Told when the backend sent the call's files with an instruction: the composer clears them. */
const filesSent = new Set<(ids: string[]) => void>();
/** Voice cards on screen: the office bar shows only when none is. */
let cards = 0;
const cardListeners = new Set<() => void>();

function set(patch: Partial<VoiceState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const fail = (errorCode: string, error: string) => set({ status: "error", errorCode, error });

const ERRORS: Record<string, string> = {
  dropped: "The voice line dropped. Start the call again.",
};

function onEvent(e: VoiceEvent) {
  switch (e.type) {
    case "voice.ready":
      set({ status: "listening", agentName: e.agentName, startedAt: Date.now() });
      line?.send({ type: "voice.timing", ms: Date.now() - talkAt });
      return;
    case "voice.state":
      return set({ status: e.state });
    case "voice.speaker":
      return set({ speaker: e.who, caption: state.caption?.role === e.who ? state.caption : null });
    case "voice.caption":
      return set({ caption: { role: e.role, text: e.text, final: e.final } });
    case "voice.interrupted": {
      // The voice was talked over: what it had not said yet is gone.
      const c = state.caption;
      if (c?.role === "agent") set({ caption: { ...c, text: wordsOf(c.text).slice(0, spokenNow(c.text)).join(" "), final: true } });
      return;
    }
    case "voice.work":
      return set({ work: e.line === null ? null : (e as WorkLine) });
    case "voice.ask":
      return set({ ask: e.ask });
    case "voice.files.sent":
      filesSent.forEach((f) => f(e.ids));
      return;
    case "voice.error":
      return fail(e.code, ERRORS[e.code] ?? e.message);
    default:
      return;
  }
}

/** How many words of the voice's caption have been spoken, from the audio clock. */
function spokenNow(text: string): number {
  const clock = line?.clock();
  return clock ? spokenWords(wordsOf(text).length, clock.span, clock.now) : wordsOf(text).length;
}

export const voiceStore = {
  get: (): VoiceState => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** True while a call is on (connecting or answered), not after an error. */
  live: (): boolean => state.status !== "off" && state.status !== "error",
  async start(agentId: string) {
    voiceStore.stop();
    const mine = ++session;
    talkAt = Date.now();
    const agent = hubStore.get().data.agents.find((a) => a.id === agentId);
    state = { ...OFF, status: "connecting", agentId, agentName: agent?.name ?? "" };
    listeners.forEach((l) => l());
    const source = hubStore.source();
    const base = source?.voiceUrl(agentId) ?? null;
    if (!base) return fail("no_backend", "Voice needs the Polly backend. This is the built-in demo.");
    // The voice matches the agent's character: a woman's voice for a woman, a man's for a man.
    const url = agent ? `${base}&voice=${agentGender(agent)}` : base;
    try {
      const settings = await source!.voiceSettings();
      if (mine !== session) return;
      if (!(settings.ready ?? settings.hasKey)) {
        return fail("no_key", settings.provider === "vertex" ? "Finish the Google Cloud setup in Settings to talk." : "Add a Gemini API key in Settings to talk.");
      }
    } catch {
      // The socket will say what is wrong.
    }
    try {
      const started = await startVoice(url, {
        event: (e) => mine === session && onEvent(e),
        closed: () => {
          if (mine !== session) return;
          line = null;
          // An error stays on the card until dismissed; a clean close just ends.
          if (state.status !== "error") set(OFF);
        },
      });
      if (mine !== session) return started.stop();
      line = started;
    } catch (error) {
      if (mine !== session) return;
      const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "NotFoundError");
      fail("mic", denied ? "Polly could not use the microphone. Allow it and try again." : error instanceof Error ? error.message : "Voice could not start.");
    }
  },
  stop() {
    session++;
    const end = line;
    line = null;
    end?.stop();
    if (state.status !== "off") {
      state = OFF;
      listeners.forEach((l) => l());
    }
  },
  /** T and the Talk buttons: start with this agent, or hang up when already talking. */
  toggle(agentId: string | null) {
    if (voiceStore.live()) return voiceStore.stop();
    if (agentId) void voiceStore.start(agentId);
  },
  muteMic(muted = !state.micMuted) {
    line?.muteMic(muted);
    set({ micMuted: muted });
  },
  muteVoice(muted = !state.voiceMuted) {
    line?.muteVoice(muted);
    set({ voiceMuted: muted });
  },
  collapse(collapsed = !state.collapsed) {
    set({ collapsed });
  },
  /** The files in the composer during the call: told to the voice, sent with the next instruction. */
  files(ids: readonly string[], names: readonly string[]) {
    line?.send({ type: "voice.files", ids: [...ids], names: [...names] });
  },
  onFilesSent(f: (ids: string[]) => void) {
    filesSent.add(f);
    return () => void filesSent.delete(f);
  },
  /** For the caption: the audio clock now. */
  clock: () => line?.clock() ?? null,
  /** A voice card mounts (chat, Home): the office bar steps aside while any is on screen. */
  cardShown() {
    cards++;
    cardListeners.forEach((l) => l());
    return () => {
      cards--;
      cardListeners.forEach((l) => l());
    };
  },
  cardsSubscribe(l: () => void) {
    cardListeners.add(l);
    return () => void cardListeners.delete(l);
  },
  cards: () => cards,
};

export const useVoice = (): VoiceState => useSyncExternalStore(voiceStore.subscribe, voiceStore.get);
export const useVoiceCards = (): number => useSyncExternalStore(voiceStore.cardsSubscribe, voiceStore.cards);
