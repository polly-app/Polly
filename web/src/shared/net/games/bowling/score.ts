// Ten-pin scoring from a player's roll list (pins down per ball), any number of frames: strikes
// add the next two balls, spares the next one, and the last frame takes a third ball after a
// strike or spare.

export type Sheet = {
  /** Per frame, the marks shown in its boxes: "X", "/", "-" or a digit. */
  marks: string[][];
  /** Running total after each frame, null until it can be counted. */
  totals: (number | null)[];
  /** The score so far (frames that can be counted). */
  total: number;
  /** Every frame has all its balls. */
  done: boolean;
};

/** The rolls grouped into frames. */
export function framesOf(rolls: readonly number[], frames: number): number[][] {
  const out: number[][] = [];
  let i = 0;
  for (let f = 0; f < frames && i < rolls.length; f++) {
    if (f < frames - 1) {
      if (rolls[i] === 10) {
        out.push([10]);
        i += 1;
      } else {
        out.push(rolls.slice(i, i + 2));
        i += 2;
      }
    } else out.push(rolls.slice(i, i + 3));
  }
  return out;
}

/** Whether the last frame has had all its balls. */
function lastDone(f: readonly number[]): boolean {
  if (f.length < 2) return false;
  if (f[0] === 10 || f[0] + f[1] === 10) return f.length === 3;
  return true;
}

export function sheet(rolls: readonly number[], frames: number): Sheet {
  const fs = framesOf(rolls, frames);
  const marks: string[][] = [];
  const totals: (number | null)[] = [];
  let run = 0;
  let i = 0;
  const digit = (n: number) => (n === 0 ? "-" : String(n));
  for (let f = 0; f < fs.length; f++) {
    const fr = fs[f];
    const last = f === frames - 1;
    // Marks.
    if (!last) {
      if (fr[0] === 10) marks.push(["X"]);
      else marks.push(fr.map((n, k) => (k === 1 && fr[0] + n === 10 ? "/" : digit(n))));
    } else {
      const m: string[] = [];
      for (let k = 0; k < fr.length; k++) {
        const n = fr[k];
        const prevFresh = k === 0 || (k === 1 && fr[0] === 10) || (k === 2 && ((fr[0] === 10 && fr[1] === 10) || (fr[0] !== 10 && fr[0] + fr[1] === 10)));
        if (n === 10 && prevFresh) m.push("X");
        else if (!prevFresh && fr[k - 1] + n === 10) m.push("/");
        else m.push(digit(n));
      }
      marks.push(m);
    }
    // Score.
    let value: number | null = null;
    if (!last) {
      if (fr[0] === 10) value = rolls[i + 1] !== undefined && rolls[i + 2] !== undefined ? 10 + rolls[i + 1] + rolls[i + 2] : null;
      else if (fr.length === 2 && fr[0] + fr[1] === 10) value = rolls[i + 2] !== undefined ? 10 + rolls[i + 2] : null;
      else if (fr.length === 2) value = fr[0] + fr[1];
      i += fr.length;
    } else value = lastDone(fr) ? fr.reduce((a, b) => a + b, 0) : null;
    if (value === null || (totals.length && totals[totals.length - 1] === null)) totals.push(null);
    else {
      run += value;
      totals.push(run);
    }
  }
  const done = fs.length === frames && lastDone(fs[frames - 1]);
  return { marks, totals, total: run, done };
}

/** The final or running score. */
export const scoreOf = (rolls: readonly number[], frames: number): number => sheet(rolls, frames).total;
