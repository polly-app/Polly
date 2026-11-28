// The Game Room's sounds, made in the browser (no files): the bowling ball's rumble down the lane
// and the pins' crash, and a dart landing in the board. Quiet, short, and never in the way: every
// error is swallowed, and nothing plays before the page has had a user gesture (the browser's rule).

type AudioContextCtor = new () => AudioContext;

let ctx: AudioContext | null = null;
let broken = false;
let noise: AudioBuffer | null = null;

function context(): AudioContext | null {
  if (ctx) return ctx;
  if (broken) return null;
  try {
    const g = globalThis as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
    const Ctor = g.AudioContext ?? g.webkitAudioContext;
    if (!Ctor) {
      broken = true;
      return null;
    }
    ctx = new Ctor();
    return ctx;
  } catch {
    broken = true;
    return null;
  }
}

/** One second of white noise, made once. */
function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === c.sampleRate) return noise;
  const b = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = b.getChannelData(0);
  let seed = 22222;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 16807) % 2147483647;
    d[i] = (seed / 2147483647) * 2 - 1;
  }
  noise = b;
  return b;
}

function ready(): AudioContext | null {
  const c = context();
  if (!c) return null;
  if (c.state === "suspended") void c.resume().catch(() => undefined);
  return c.state === "closed" ? null : c;
}

/** A burst of filtered noise. */
function burst(c: AudioContext, at: number, dur: number, gain: number, type: BiquadFilterType, freq: number, q = 1) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(at, Math.random() * 0.5);
  src.stop(at + dur + 0.02);
}

/** A short wooden knock: a damped low tone. */
function knock(c: AudioContext, at: number, freq: number, gain: number) {
  const o = c.createOscillator();
  o.type = "triangle";
  o.frequency.setValueAtTime(freq, at);
  o.frequency.exponentialRampToValueAtTime(freq * 0.6, at + 0.09);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + 0.14);
}

/**
 * A roll: the rumble from now until the ball meets the pins (`hit` seconds, or about four if it
 * never does), then the crash, louder for more pins down.
 */
export function playRoll(_roll: unknown, hit: number | null, down: number): void {
  try {
    const c = ready();
    if (!c) return;
    const t0 = c.currentTime + 0.02;
    const run = hit ?? 3.6;
    // The rumble: low noise that swells a little as the ball gathers pace, then fades into the pit.
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 180;
    f.Q.value = 0.7;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.12);
    g.gain.linearRampToValueAtTime(0.32, t0 + run * 0.85);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + run + (hit === null ? 0.6 : 0.25));
    src.connect(f).connect(g).connect(c.destination);
    src.start(t0);
    src.stop(t0 + run + 0.8);
    if (hit === null || down <= 0) {
      if (hit !== null) knock(c, t0 + run, 420, 0.25);
      return;
    }
    // The crash: a hard first hit, then the pins knocking into each other and the pit.
    const at = t0 + hit;
    const k = Math.min(1, down / 10);
    burst(c, at, 0.35 + 0.4 * k, 0.35 + 0.35 * k, "bandpass", 2400, 0.8);
    knock(c, at, 520, 0.5);
    const n = 3 + Math.round(down * 1.3);
    for (let i = 0; i < n; i++) {
      const dt = 0.03 + Math.random() * (0.25 + 0.5 * k);
      knock(c, at + dt, 380 + Math.random() * 520, 0.12 + Math.random() * 0.2);
      if (i % 3 === 0) burst(c, at + dt, 0.12, 0.08 + 0.1 * k, "highpass", 3000, 0.7);
    }
  } catch {
    // Silent.
  }
}

/** A dart landing: a short thud into sisal, or a clack off the wire/surround when it misses. */
export function playDart(hit: boolean): void {
  try {
    const c = ready();
    if (!c) return;
    const at = c.currentTime + 0.01;
    if (hit) {
      knock(c, at, 190, 0.45);
      burst(c, at, 0.06, 0.18, "bandpass", 900, 1.2);
    } else {
      knock(c, at, 700, 0.25);
      burst(c, at, 0.05, 0.12, "highpass", 2500, 0.8);
    }
  } catch {
    // Silent.
  }
}

/** Creates (and resumes) the audio context from a user gesture, so the first throw is heard. */
export function primeSound(): void {
  try {
    const c = context();
    if (c && c.state === "suspended") void c.resume().catch(() => undefined);
  } catch {
    // Silent.
  }
}
