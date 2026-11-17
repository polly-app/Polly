// The state of the voice conversation, for the pill and the microphone buttons.

import { useSyncExternalStore } from "react";
import { hubStore } from "../hubStore";
import { startVoice, type VoiceEvent } from "./voiceClient";

export type VoiceStatus = "off" | "connecting" | "listening" | "thinking" | "speaking" | "error";

export type VoiceState = {
  status: VoiceStatus;
  agentId: string | null;
  agentName: string;
  /** What the voice layer last heard and last said, for the pill. */
  heard: string;
  said: string;
  /** Set with `error`: `no_key`, `no_backend`, `mic`, `failed`. */
  errorCode: string;
  error: string;
};

const OFF: VoiceState = { status: "off", agentId: null, agentName: "", heard: "", said: "", errorCode: "", error: "" };
let state: VoiceState = OFF;
let stop: (() => void) | null = null;
/** Guards against a slow start finishing after the user already hung up or started another. */
let session = 0;
const listeners = new Set<() => void>();
function set(patch: Partial<VoiceState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const fail = (errorCode: string, error: string) => set({ status: "error", errorCode, error });

function onEvent(e: VoiceEvent) {
  if (e.type === "voice.ready") set({ status: "listening", agentName: e.agentName });
  else if (e.type === "voice.state") set({ status: e.state });
  else if (e.type === "voice.transcript") set(e.role === "user" ? { heard: e.text } : { said: e.text });
  else if (e.type === "voice.error") fail(e.code, e.message);
}

export const voiceStore = {
  get: (): VoiceState => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  async start(agentId: string) {
    voiceStore.stop();
    const mine = ++session;
    const agent = hubStore.get().data.agents.find((a) => a.id === agentId);
    state = { ...OFF, status: "connecting", agentId, agentName: agent?.name ?? "" };
    listeners.forEach((l) => l());
    const source = hubStore.source();
    const url = source?.voiceUrl(agentId) ?? null;
    if (!url) return fail("no_backend", "Voice needs the Polly backend. This is the built-in demo.");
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
      const end = await startVoice(url, {
        event: (e) => mine === session && onEvent(e),
        closed: () => {
          if (mine !== session) return;
          stop = null;
          // An error stays on the pill until dismissed; a clean close just ends.
          if (state.status !== "error") set(OFF);
        },
      });
      if (mine !== session) return end();
      stop = end;
    } catch (error) {
      if (mine !== session) return;
      const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "NotFoundError");
      fail("mic", denied ? "Polly could not use the microphone. Allow it and try again." : error instanceof Error ? error.message : "Voice could not start.");
    }
  },
  stop() {
    session++;
    const end = stop;
    stop = null;
    end?.();
    if (state.status !== "off") {
      state = OFF;
      listeners.forEach((l) => l());
    }
  },
  /** T and the microphone buttons: start with this agent, or hang up when already talking. */
  toggle(agentId: string | null) {
    if (state.status !== "off" && state.status !== "error") return voiceStore.stop();
    if (agentId) void voiceStore.start(agentId);
  },
};

export const useVoice = (): VoiceState => useSyncExternalStore(voiceStore.subscribe, voiceStore.get);
