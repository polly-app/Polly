// The caption source's pure parts (spec meeting-notes): an energy gate that cuts 16 kHz PCM into
// spoken segments, and the PCM's base64 for the backend. No DOM or audio APIs, so tests feed it
// straight.

export const RATE = 16_000;
/** 20 ms frames. */
const FRAME = RATE / 50;

export type SegmenterOptions = {
  /** RMS (0..1) a frame needs to count as speech, and below which it is quiet again. */
  on: number;
  off: number;
  /** Speech this long (ms) at least, else the segment is dropped. */
  minMs: number;
  /** A segment is cut here even while speech goes on. */
  maxMs: number;
  /** Quiet this long ends a segment. */
  hangMs: number;
  /** Audio kept from before the speech started. */
  preMs: number;
};

export const SEGMENTS: SegmenterOptions = { on: 0.02, off: 0.012, minMs: 400, maxMs: 15_000, hangMs: 700, preMs: 200 };

export type Segment = { pcm: Int16Array; startMs: number; ms: number };

/**
 * An energy gate over 16 kHz PCM. Feed it chunks with the time (ms) the chunk ends; it returns the
 * segments that finished. Pure apart from its own buffers.
 */
export function createSegmenter(opts: SegmenterOptions = SEGMENTS) {
  const frames: Int16Array[] = [];
  const pre: Int16Array[] = [];
  let carry = new Int16Array(0);
  let speaking = false;
  let voiced = 0;
  let quiet = 0;
  let startMs = 0;
  const preFrames = Math.round(opts.preMs / 20);
  const maxFrames = Math.round(opts.maxMs / 20);
  const hangFrames = Math.round(opts.hangMs / 20);
  const minFrames = Math.round(opts.minMs / 20);

  const close = (out: Segment[]) => {
    if (voiced >= minFrames) {
      const total = frames.reduce((n, f) => n + f.length, 0);
      const pcm = new Int16Array(total);
      let at = 0;
      for (const f of frames) {
        pcm.set(f, at);
        at += f.length;
      }
      out.push({ pcm, startMs, ms: (total / RATE) * 1000 });
    }
    frames.length = 0;
    speaking = false;
    voiced = 0;
    quiet = 0;
  };

  return (chunk: Int16Array, endMs: number): Segment[] => {
    const out: Segment[] = [];
    const all = new Int16Array(carry.length + chunk.length);
    all.set(carry);
    all.set(chunk, carry.length);
    const whole = Math.floor(all.length / FRAME);
    let ms = endMs - (all.length / RATE) * 1000;
    for (let i = 0; i < whole; i++) {
      const f = all.slice(i * FRAME, (i + 1) * FRAME);
      let sum = 0;
      for (let k = 0; k < f.length; k++) sum += (f[k] / 32768) ** 2;
      const rms = Math.sqrt(sum / f.length);
      if (!speaking) {
        pre.push(f);
        if (pre.length > preFrames) pre.shift();
        if (rms >= opts.on) {
          speaking = true;
          startMs = ms - opts.preMs;
          frames.push(...pre);
          pre.length = 0;
          voiced = 1;
        }
      } else {
        frames.push(f);
        if (rms >= opts.off) {
          voiced++;
          quiet = 0;
        } else quiet++;
        if (quiet >= hangFrames || frames.length >= maxFrames) close(out);
      }
      ms += 20;
    }
    carry = all.slice(whole * FRAME);
    return out;
  };
}

export function pcmBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

