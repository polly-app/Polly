// The lift's counter tick: a 0.12 s decaying 880 Hz tone. Every error is swallowed, so a blocked or
// missing audio device never stops a ride.
//
// Creating an AudioContext opens the audio device, which takes up to ~100 ms. Done on the floor
// pick, that stalled the first frame of the first ride, so `prepareDing` creates it while the page
// loads (suspended: nothing can play before a user gesture) and the floor pick only resumes it.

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

/** Creates the audio context when the page is next idle (during loading), without playing anything. */
export function prepareDing(): void {
  const g = globalThis as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (g.requestIdleCallback) g.requestIdleCallback(() => void context(), { timeout: 2000 });
  else setTimeout(() => void context(), 0);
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
