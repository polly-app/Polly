// How loud Polly's voice is right now (0..1), for the notch's speaking glyph. audioOut.ts records
// the loudness of each chunk it schedules, by the time it plays; the glyph reads `speakLevel()`
// on its own frames. No timers here.

type Segment = { start: number; end: number; levels: Float32Array; step: number };

let clock: (() => number) | null = null;
let segments: Segment[] = [];

/** Window of one level value, in seconds (about one animation frame at 12 fps... a little finer). */
const STEP = 0.05;

/** RMS per STEP window of a chunk, scaled so normal speech sits around 0.5..0.9. */
export function chunkLevels(samples: Float32Array, rate: number): Float32Array {
  const per = Math.max(1, Math.round(rate * STEP));
  const out = new Float32Array(Math.ceil(samples.length / per));
  for (let w = 0; w < out.length; w++) {
    let sum = 0;
    const from = w * per;
    const to = Math.min(samples.length, from + per);
    for (let i = from; i < to; i++) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / Math.max(1, to - from));
    out[w] = Math.min(1, rms * 4.5);
  }
  return out;
}

/** Called by audioOut when a chunk is scheduled at `start` (audio clock seconds). */
export function recordSpeech(now: () => number, start: number, samples: Float32Array, rate: number) {
  clock = now;
  const levels = chunkLevels(samples, rate);
  const end = start + samples.length / rate;
  const t = now();
  segments = segments.filter((s) => s.end > t).concat({ start, end, levels, step: STEP });
}

/** Everything queued was dropped (flush). */
export function clearSpeech() {
  segments = [];
}

/** Polly's loudness now, 0 when nothing is playing. */
export function speakLevel(): number {
  if (!clock || segments.length === 0) return 0;
  const t = clock();
  const s = segments.find((x) => t >= x.start && t < x.end);
  if (!s) return 0;
  const i = Math.min(s.levels.length - 1, Math.floor((t - s.start) / s.step));
  return s.levels[i] ?? 0;
}
