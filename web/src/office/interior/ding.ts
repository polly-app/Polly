// The lift's counter tick: a 0.12 s decaying 880 Hz tone. The audio context is created on first
// use, which is always inside a user gesture (a tablet click or key), and every error is swallowed,
// so a blocked or missing audio device never stops a ride.

type AudioContextCtor = new () => AudioContext;

let ctx: AudioContext | null = null;
/** Set once creating the context failed: do not try again on every tick. */
let broken = false;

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

/** Creates (and resumes) the audio context without playing anything. Call it from a user gesture. */
export function primeDing(): void {
  try {
    const c = context();
    if (c && c.state === "suspended") void c.resume().catch(() => undefined);
  } catch {
    // Silent ride.
  }
}

/** Plays one tick. Never throws. */
export function ding(): void {
  try {
    const c = context();
    if (!c) return;
    if (c.state === "suspended") void c.resume().catch(() => undefined);
    const t0 = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.18, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + 0.12);
  } catch {
    // Silent ride.
  }
}

/** For tests: forgets the cached context. */
export function resetDing(): void {
  ctx = null;
  broken = false;
}
