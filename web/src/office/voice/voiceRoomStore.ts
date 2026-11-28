// The office voice state for the UI: call status, my mic and camera, who talks, who is muted, the
// screen share and theater view. Written by lkSession.ts; read with `useVoiceRoom`.
//
// Media tracks are not React state: they live in `media` (mutated in place), and `mediaVersion`
// bumps when the set changes so components that draw video re-render.

import { useSyncExternalStore } from "react";

export type CallStatus = "off" | "connecting" | "live" | "error";
export type Theater = "off" | "scene" | "dom";
/** Where my share goes: the boardroom display, or a Meeting floor screen (spec meeting-screens). */
export type ShareTarget = "boardroom" | 1 | 2 | 3 | 4;

export type VoiceRoomState = {
  status: CallStatus;
  /** My office mic is muted (true until the person unmutes once). */
  muted: boolean;
  /** Muted by agent voice, which has the mic; `muted` is what it goes back to. */
  agentHolds: boolean;
  /** The person allowed the microphone (unmuted once). */
  micReady: boolean;
  cameraOn: boolean;
  /** Presence ids speaking now (mine included), from LiveKit's active speakers. */
  talking: ReadonlySet<string>;
  /** Presence ids on the call with no live mic. */
  mutedPeers: ReadonlySet<string>;
  /** Who shares a screen onto the boardroom display, from the room. */
  shareHolder: string | null;
  /** I am sharing. */
  sharing: boolean;
  /** Where my share is (null while not sharing). */
  shareTarget: ShareTarget | null;
  inBoardroom: boolean;
  /** Presence ids in the boardroom now (mine included), for the door sign. */
  boardroom: readonly string[];
  theater: Theater;
  /** A short line for the HUD ("Ada is sharing"), or null. */
  notice: string | null;
  mediaVersion: number;
};

export const VOICE_START: VoiceRoomState = {
  status: "off",
  muted: true,
  agentHolds: false,
  micReady: false,
  cameraOn: false,
  talking: new Set(),
  mutedPeers: new Set(),
  shareHolder: null,
  sharing: false,
  shareTarget: null,
  inBoardroom: false,
  boardroom: [],
  theater: "off",
  notice: null,
  mediaVersion: 0,
};

let state = VOICE_START;
const listeners = new Set<() => void>();

export const voiceRoom = {
  get: (): VoiceRoomState => state,
  set(patch: Partial<VoiceRoomState>) {
    let changed = false;
    for (const k of Object.keys(patch) as (keyof VoiceRoomState)[]) {
      if (!Object.is(state[k], patch[k])) changed = true;
    }
    if (!changed) return;
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export const useVoiceRoom = (): VoiceRoomState => useSyncExternalStore(voiceRoom.subscribe, voiceRoom.get);

/** Live video tracks, read by the bubbles and the boardroom display. */
export const media = {
  /** Camera tracks by presence id (others', live and unmuted). */
  cameras: new Map<string, MediaStreamTrack>(),
  /** My own camera while it is on and published (the meeting's self view). */
  selfCamera: null as MediaStreamTrack | null,
  /** The boardroom's shared screen (mine while I share there, else the holder's once subscribed). */
  screen: null as MediaStreamTrack | null,
  /** Meeting shares by presence id (mine while I share onto a hall screen, else each holder's once subscribed). */
  shares: new Map<string, MediaStreamTrack>(),
};

export const bumpMedia = () => voiceRoom.set({ mediaVersion: state.mediaVersion + 1 });

/** Same members, in any order. */
export const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((x) => b.has(x));
