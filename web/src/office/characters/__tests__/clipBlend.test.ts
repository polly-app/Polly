import { describe, expect, it } from "vitest";
import { AnimationClip, Quaternion, QuaternionKeyframeTrack, VectorKeyframeTrack } from "three";
import { blendClips, weightForSpeed } from "../clipBlend";

const quat = (angle: number) => new Quaternion().setFromAxisAngle({ x: 0, y: 1, z: 0 } as never, angle).toArray();

function clip(duration: number, angle: number, y: number, extra = false): AnimationClip {
  return new AnimationClip("c", duration, [
    new QuaternionKeyframeTrack("Bip01_Spine.quaternion", [0, duration], [...quat(0), ...quat(angle)]),
    new VectorKeyframeTrack("Bip01.position", [0, duration], [0, y, 0, 0, y, 0]),
    ...(extra ? [new VectorKeyframeTrack("Bip01_Only_A.position", [0, duration], [0, 0, 0, 1, 1, 1])] : []),
  ]);
}

describe("blendClips", () => {
  it("lasts the blended cycle and blends values at the same point of the cycle", () => {
    const out = blendClips("dash", clip(1, 0.4, 1, true), clip(0.5, 0.8, 0.8), 0.5);
    expect(out.duration).toBeCloseTo(0.75);
    // Tracks only one clip has are dropped.
    expect(out.tracks.map((t) => t.name).sort()).toEqual(["Bip01.position", "Bip01_Spine.quaternion"]);
    const pos = out.tracks.find((t) => t.name === "Bip01.position")!;
    expect(pos.values[1]).toBeCloseTo(0.9);
    const rot = out.tracks.find((t) => t.name === "Bip01_Spine.quaternion")!;
    // The end of the cycle: halfway between 0.4 and 0.8 radians.
    const end = new Quaternion().fromArray(rot.values, rot.values.length - 4);
    expect(2 * Math.acos(end.w)).toBeCloseTo(0.6, 3);
  });

  it("gives back the first clip at weight 0", () => {
    const a = clip(1, 0.4, 1);
    const out = blendClips("x", a, clip(0.5, 0.8, 0.8), 0);
    expect(out.duration).toBe(1);
    expect(out.tracks.find((t) => t.name === "Bip01.position")!.values[1]).toBeCloseTo(1);
  });
});

describe("weightForSpeed", () => {
  // The male run and sprint clips: 2.88 m/s over 0.73 s, 5.84 m/s over 0.60 s.
  const run = { speed: 2.88, duration: 0.73 };
  const sprint = { speed: 5.84, duration: 0.6 };
  it("finds the blend that covers the wanted speed", () => {
    const w = weightForSpeed(4.2, run, sprint);
    const stride = run.speed * run.duration + (sprint.speed * sprint.duration - run.speed * run.duration) * w;
    const duration = run.duration + (sprint.duration - run.duration) * w;
    expect(stride / duration).toBeCloseTo(4.2, 6);
    expect(w).toBeGreaterThan(0.3);
    expect(w).toBeLessThan(0.6);
  });
  it("clamps outside the two speeds", () => {
    expect(weightForSpeed(1, run, sprint)).toBe(0);
    expect(weightForSpeed(9, run, sprint)).toBe(1);
  });
});
