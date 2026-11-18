// Bakes one looping clip from two looping clips of the same gait, for a speed between theirs:
// a jog between the run and the sprint. Both clips are sampled at the same point of the stride
// (normalised time, plus an offset for clips whose cycles start on a different foot phase), so
// the feet stay in step; rotations are slerped, everything else lerped. The result lasts the
// blended cycle length. Pure: no scene, works in tests.

import { AnimationClip, type KeyframeTrack, Quaternion, QuaternionKeyframeTrack, VectorKeyframeTrack } from "three";

/** Samples per second of the baked clip (the source clips are keyed at 15 fps). */
const RATE = 30;

const qa = new Quaternion();
const qb = new Quaternion();

/** A sampler for `track`: its value at time `t`, written into `out`. */
function sampler(track: KeyframeTrack): (t: number, out: number[]) => void {
  // Quaternion tracks override this with a slerping interpolant.
  const interp = track.InterpolantFactoryMethodLinear(new Float32Array(track.getValueSize()));
  return (t, out) => {
    const v = interp.evaluate(t) as ArrayLike<number>;
    for (let i = 0; i < v.length; i++) out[i] = v[i];
  };
}

/**
 * `w` of the way from `a` to `b` (0 is all `a`). `offsetB` is how far into its cycle `b` is when
 * `a` starts (0..1). Tracks only one clip has are dropped.
 */
export function blendClips(name: string, a: AnimationClip, b: AnimationClip, w: number, offsetB = 0): AnimationClip {
  const duration = a.duration + (b.duration - a.duration) * w;
  const n = Math.max(2, Math.round(duration * RATE) + 1);
  const byName = new Map(b.tracks.map((t) => [t.name, t]));
  const tracks: KeyframeTrack[] = [];
  for (const ta of a.tracks) {
    const tb = byName.get(ta.name);
    if (!tb) continue;
    const size = ta.getValueSize();
    const isQuat = ta instanceof QuaternionKeyframeTrack || ta.ValueTypeName === "quaternion";
    const times = new Float32Array(n);
    const values = new Float32Array(n * size);
    const va: number[] = new Array(size);
    const vb: number[] = new Array(size);
    const sa = sampler(ta);
    const sb = sampler(tb);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      sa(u * a.duration, va);
      const ub = u + offsetB;
      sb((ub > 1 ? ub - 1 : ub) * b.duration, vb);
      times[i] = u * duration;
      if (isQuat) {
        qa.fromArray(va);
        qb.fromArray(vb);
        qa.slerp(qb, w).toArray(values, i * size);
      } else for (let k = 0; k < size; k++) values[i * size + k] = va[k] + (vb[k] - va[k]) * w;
    }
    tracks.push(isQuat ? new QuaternionKeyframeTrack(ta.name, times, values) : new VectorKeyframeTrack(ta.name, times, values));
  }
  return new AnimationClip(name, duration, tracks);
}

/**
 * The weight that makes the blend cover `speed` m/s, given each clip's speed and cycle length.
 * The blend covers lerp(strides) in lerp(durations), so this solves that for `w`, clamped to 0..1.
 */
export function weightForSpeed(speed: number, a: { speed: number; duration: number }, b: { speed: number; duration: number }): number {
  const sa = a.speed * a.duration;
  const sb = b.speed * b.duration;
  // speed = (sa + (sb - sa) w) / (da + (db - da) w)
  const denom = sb - sa - speed * (b.duration - a.duration);
  if (Math.abs(denom) < 1e-9) return 0;
  return Math.min(Math.max((speed * a.duration - sa) / denom, 0), 1);
}
