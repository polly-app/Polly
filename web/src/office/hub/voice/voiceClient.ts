// One voice conversation from the page's side: microphone in, speech out, over the backend's
// `/voice` socket. The backend holds the live session and the API key; this file only moves audio.
//
// Up: 16 kHz mono PCM16 in binary frames. Down: 24 kHz mono PCM16 in binary frames, plus JSON
// frames (`voice.ready`, `voice.state`, `voice.transcript`, `voice.interrupted`, `voice.error`).

import { createDownsampler, pcm16ToFloat } from "./pcm";

export type VoiceEvent =
  | { type: "voice.ready"; agentId: string; agentName: string; inputRate: number; outputRate: number }
  | { type: "voice.state"; state: "listening" | "thinking" | "speaking" }
  | { type: "voice.transcript"; role: "user" | "voice"; text: string }
  | { type: "voice.instruction"; text: string }
  | { type: "voice.interrupted" }
  | { type: "voice.error"; code: string; message: string };

export type VoiceHandlers = { event(e: VoiceEvent): void; closed(reason: string): void };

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

/** Starts a conversation. Rejects when the microphone is refused or missing. Returns `stop`. */
export async function startVoice(url: string, handlers: VoiceHandlers): Promise<() => void> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This view cannot use the microphone.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = new AudioContext();
  let stopped = false;
  let ready = false;
  let inputRate = 16000;
  let outputRate = 24000;
  let downsample = createDownsampler(ctx.sampleRate, inputRate);
  let playAt = 0;
  const playing = new Set<AudioBufferSourceNode>();

  const ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";

  const stop = (reason = "stopped") => {
    if (stopped) return;
    stopped = true;
    stream.getTracks().forEach((t) => t.stop());
    playing.forEach((n) => n.stop());
    void ctx.close();
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "voice.stop" }));
    ws.close();
    handlers.closed(reason);
  };

  const flush = () => {
    playing.forEach((n) => n.stop());
    playing.clear();
    playAt = 0;
  };

  const play = (bytes: ArrayBuffer) => {
    const samples = pcm16ToFloat(bytes);
    if (!samples.length) return;
    const buffer = ctx.createBuffer(1, samples.length, outputRate);
    buffer.getChannelData(0).set(samples);
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    // Chunks are queued back to back, with a little lead so the first one is not clipped.
    playAt = Math.max(playAt, ctx.currentTime + 0.04);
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
    handlers.event(e);
  };
  ws.onclose = () => stop("closed");
  ws.onerror = () => stop("error");

  const source = ctx.createMediaStreamSource(stream);
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" })));
  const mic = new AudioWorkletNode(ctx, "polly-mic");
  mic.port.onmessage = (m) => {
    if (!ready || stopped || ws.readyState !== WebSocket.OPEN) return;
    const pcm = downsample(m.data as Float32Array);
    if (pcm.length) ws.send(pcm.buffer as ArrayBuffer);
  };
  source.connect(mic);
  // The worklet has no output; a muted route to the destination keeps it pulled on every browser.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  mic.connect(mute).connect(ctx.destination);
  if (ctx.state === "suspended") await ctx.resume();

  return () => stop();
}
