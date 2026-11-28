// One voice call from the page's side: microphone in, speech out, over the backend's `/voice`
// socket. The backend holds the live session, its tools and the API key; this file moves audio
// and the call's frames.
//
// Up: 16 kHz mono PCM16 in binary frames, plus `voice.mute {mic}`, `voice.files {ids, names}`,
// `voice.timing {ms}` and `voice.stop`. Down: 24 kHz mono PCM16 in binary frames, plus the JSON
// frames in `VoiceEvent` (backend `chief/call/session.py`).

import type { AudioSpan } from "./captionClock";
import { createDownsampler, pcm16ToFloat } from "./pcm";

export type WorkLine = { line: "working" | "waiting" | "stuck" | "reconnecting"; who?: string; since?: number | null; detail?: string };
export type VoiceAsk = { approvalId: string; agentId: string; who: string; question: string; detail: string; options: { id: string; label: string; n: number }[] };

export type VoiceEvent =
  | { type: "voice.ready"; agentId: string; agentName: string; inputRate: number; outputRate: number; mode?: string; callId?: string }
  | { type: "voice.state"; state: "listening" | "thinking" | "speaking" }
  | { type: "voice.speaker"; who: "you" | "agent" }
  | { type: "voice.caption"; role: "you" | "agent"; text: string; final: boolean }
  /** The meeting voice's transcript (meeting mode). */
  | { type: "voice.transcript"; role: "user" | "voice"; text: string }
  | { type: "voice.instruction"; text: string }
  | { type: "voice.interrupted" }
  | ({ type: "voice.work" } & (WorkLine | { line: null }))
  | { type: "voice.ask"; ask: VoiceAsk | null }
  | { type: "voice.files.sent"; ids: string[] }
  | { type: "voice.call.start"; at: number }
  | { type: "voice.call.end"; at: number; minutes: number }
  | { type: "voice.error"; code: string; message: string };

export type VoiceHandlers = { event(e: VoiceEvent): void; closed(reason: string): void };

/** A running call: hang up, mute, send a frame, and read the audio clock for the caption. */
export type VoiceLine = {
  stop(): void;
  /** Mic off: no frames are posted, and the backend ends the audio stream once. */
  muteMic(muted: boolean): void;
  /** Voice off: its audio is dropped (the caption still shows). */
  muteVoice(muted: boolean): void;
  send(frame: Record<string, unknown>): void;
  /** The current voice turn's audio span and the audio clock now, for the caption. */
  clock(): { span: AudioSpan | null; now: number };
};

// Posts raw microphone blocks to the page; resampling happens there. The meeting voice uses it too.
export const WORKLET = `
class PollyMic extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("polly-mic", PollyMic);
`;

/** Starts a call. Rejects when the microphone is refused or missing. */
export async function startVoice(url: string, handlers: VoiceHandlers): Promise<VoiceLine> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This view cannot use the microphone.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = new AudioContext();
  let stopped = false;
  let ready = false;
  let micMuted = false;
  let inputRate = 16000;
  let outputRate = 24000;
  let downsample = createDownsampler(ctx.sampleRate, inputRate);
  let playAt = 0;
  // The current voice turn's audio: when its first chunk starts. Reset when the boss speaks.
  let spanStart: number | null = null;
  const playing = new Set<AudioBufferSourceNode>();
  // Speech goes through one gain node, so muting the voice drops its audio without stopping it.
  const out = ctx.createGain();
  out.connect(ctx.destination);

  const ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";

  const send = (frame: Record<string, unknown>) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame));
  };

  const stop = (reason = "stopped") => {
    if (stopped) return;
    stopped = true;
    stream.getTracks().forEach((t) => t.stop());
    playing.forEach((n) => n.stop());
    void ctx.close();
    send({ type: "voice.stop" });
    ws.close();
    handlers.closed(reason);
  };

  const flush = () => {
    playing.forEach((n) => n.stop());
    playing.clear();
    playAt = 0;
    spanStart = null;
  };

  const play = (bytes: ArrayBuffer) => {
    const samples = pcm16ToFloat(bytes);
    if (!samples.length) return;
    const buffer = ctx.createBuffer(1, samples.length, outputRate);
    buffer.getChannelData(0).set(samples);
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(out);
    // Chunks are queued back to back, with a little lead so the first one is not clipped.
    playAt = Math.max(playAt, ctx.currentTime + 0.04);
    if (spanStart === null) spanStart = playAt;
    node.start(playAt);
    playAt += buffer.duration;
    playing.add(node);
    node.onended = () => playing.delete(node);
  };

  ws.onmessage = (m) => {
    if (typeof m.data !== "string") return play(m.data as ArrayBuffer);
    let e: VoiceEvent;
    try {
      e = JSON.parse(m.data) as VoiceEvent;
    } catch {
      return;
    }
    if (e.type === "voice.ready") {
      inputRate = e.inputRate || inputRate;
      outputRate = e.outputRate || outputRate;
      downsample = createDownsampler(ctx.sampleRate, inputRate);
      ready = true;
    } else if (e.type === "voice.interrupted") flush();
    else if (e.type === "voice.speaker" && e.who === "you") spanStart = null;
    handlers.event(e);
  };
  ws.onclose = () => stop("closed");
  ws.onerror = () => stop("error");

  const source = ctx.createMediaStreamSource(stream);
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" })));
  const mic = new AudioWorkletNode(ctx, "polly-mic");
  mic.port.onmessage = (m) => {
    if (!ready || stopped || micMuted || ws.readyState !== WebSocket.OPEN) return;
    const pcm = downsample(m.data as Float32Array);
    if (pcm.length) ws.send(pcm.buffer as ArrayBuffer);
  };
  source.connect(mic);
  // The worklet has no output; a muted route to the destination keeps it pulled on every browser.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  mic.connect(mute).connect(ctx.destination);
  if (ctx.state === "suspended") await ctx.resume();

  return {
    stop: () => stop(),
    muteMic(muted) {
      if (muted === micMuted) return;
      micMuted = muted;
      send({ type: "voice.mute", mic: muted });
    },
    muteVoice(muted) {
      out.gain.value = muted ? 0 : 1;
    },
    send,
    clock: () => ({ span: spanStart === null ? null : { start: spanStart, end: playAt }, now: ctx.currentTime }),
  };
}
