// Plays Polly's speech: 24 kHz mono PCM16 chunks, queued back to back; `flush` drops what is
// queued (the user spoke over her, or pressed Esc).

import { pcm16ToFloat } from "../../office/hub/voice/pcm";
import { clearSpeech, recordSpeech } from "./speakLevel";

/** The part of an AudioContext this needs, so a test can stand in for it. */
export type AudioLike = {
  currentTime: number;
  destination: unknown;
  createBuffer(channels: number, length: number, rate: number): { duration: number; getChannelData(c: number): Float32Array };
  /** Present on a real AudioContext: a context made without a user gesture starts suspended. */
  state?: string;
  resume?(): Promise<void>;
  createBufferSource(): { buffer: unknown; connect(d: unknown): void; start(at: number): void; stop(): void; onended: (() => void) | null };
};

export const OUTPUT_RATE = 24000;

export function createAudioOut(ctx: AudioLike, rate = OUTPUT_RATE) {
  let playAt = 0;
  const playing = new Set<{ stop(): void }>();
  return {
    play(bytes: ArrayBuffer) {
      if (ctx.state === "suspended") void ctx.resume?.();
      const samples = pcm16ToFloat(bytes);
      if (!samples.length) return;
      const buffer = ctx.createBuffer(1, samples.length, rate);
      buffer.getChannelData(0).set(samples);
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(ctx.destination);
      // A little lead, so the first chunk is not clipped.
      playAt = Math.max(playAt, ctx.currentTime + 0.04);
      node.start(playAt);
      recordSpeech(() => ctx.currentTime, playAt, samples, rate);
      playAt += buffer.duration;
      playing.add(node);
      node.onended = () => playing.delete(node);
    },
    flush() {
      playing.forEach((n) => n.stop());
      playing.clear();
      playAt = 0;
      clearSpeech();
    },
    get queued() {
      return playing.size;
    },
  };
}
