// A seeded integer generator (mulberry32 on Math.imul), the only source of chance in the game
// rules. The server picks the seed; the state carries it, so a replay (and a room read back from storage)
// gives the same numbers. Integer ops and `+ - * /` only, so every engine agrees.

export type Rng = {
  /** 0 <= x < 1. */
  next(): number;
  /** 0 <= x < n, an integer. */
  int(n: number): number;
  /** About normal, mean 0, sigma 1 (the sum of six uniforms; no log or cos). */
  normal(): number;
  /** The seed to store so the sequence carries on from here. */
  seed(): number;
};

/** A seed for a fresh game from any number (kept as a 32-bit unsigned integer). */
export const toSeed = (n: number): number => (Number.isFinite(n) ? n >>> 0 : 0);

export function makeRng(seed: number): Rng {
  let a = toSeed(seed);
  const step = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next: step,
    int: (n) => Math.min(n - 1, Math.floor(step() * n)),
    normal: () => {
      let s = 0;
      for (let i = 0; i < 6; i++) s += step();
      // Six uniforms: mean 3, variance 0.5.
      return (s - 3) / 0.7071067811865476;
    },
    seed: () => a,
  };
}
