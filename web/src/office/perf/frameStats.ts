// Frame statistics. Pure: no React, no three.js.

/** A fixed-size window of the most recent samples. */
export class RingBuffer {
  private readonly buf: Float64Array;
  private head = 0;
  private n = 0;

  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError(`RingBuffer: bad capacity ${capacity}`);
    this.buf = new Float64Array(capacity);
  }

  push(v: number): void {
    this.buf[this.head] = v;
    this.head = (this.head + 1) % this.capacity;
    if (this.n < this.capacity) this.n++;
  }

  get length(): number {
    return this.n;
  }

  clear(): void {
    this.head = 0;
    this.n = 0;
  }

  /** The samples, oldest first. */
  values(): Float64Array {
    const out = new Float64Array(this.n);
    const start = (this.head - this.n + this.capacity) % this.capacity;
    for (let i = 0; i < this.n; i++) out[i] = this.buf[(start + i) % this.capacity];
    return out;
  }
}

const sorted = (samples: ArrayLike<number>): Float64Array => Float64Array.from(samples).sort();

/** Nearest-rank percentile `p` (0..1). 0 for no samples. */
export function percentile(samples: ArrayLike<number>, p: number): number {
  const n = samples.length;
  if (n === 0) return 0;
  const s = sorted(samples);
  const rank = Math.min(Math.max(Math.ceil(p * n), 1), n);
  return s[rank - 1];
}

/** Nearest-rank 95th percentile. */
export const p95 = (samples: ArrayLike<number>): number => percentile(samples, 0.95);

/** The median (mean of the two middle values for an even count). 0 for no samples. */
export function median(samples: ArrayLike<number>): number {
  const n = samples.length;
  if (n === 0) return 0;
  const s = sorted(samples);
  return n % 2 === 1 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

/** requestAnimationFrame rate from frame times in ms: 1000 / median. 0 for no samples. */
export function displayRate(frameTimes: ArrayLike<number>): number {
  const m = median(frameTimes);
  return m > 0 ? 1000 / m : 0;
}

/** The frame budget in ms for a display rate: 8.3 at 90 Hz or more, else 16.6. */
export function frameBudget(rateHz: number): 8.3 | 16.6 {
  return rateHz >= 90 ? 8.3 : 16.6;
}
