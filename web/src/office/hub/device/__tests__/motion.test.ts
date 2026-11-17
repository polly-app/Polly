import { Matrix4, Vector3, Vector4 } from "three";
import { describe, expect, it } from "vitest";
import { blankPose, CLOSE_MS, type DeviceClock, domTransform, FADE_MS, isGone, isSettled, layoutFromDom, OPEN_MS, poseAt, progressAt, screenMatrix, syncClock } from "../motion";

const freshClock = (): DeviceClock => ({ open: false, from: 0, at: -1e9, reduced: false });

/** Where the 3D iPad camera draws a point of the screen, in stage pixels. */
function project3d(l: ReturnType<typeof layoutFromDom>, screen: Matrix4, px: number, py: number) {
  const q = new Vector3(px / l.scale, -py / l.scale, 0).applyMatrix4(screen);
  return [l.stageW / 2 + (l.perspective * q.x) / -q.z, l.stageH / 2 - (l.perspective * q.y) / -q.z];
}

/** Where the browser draws the same point of the DOM screen with the CSS transform. */
function projectCss(l: ReturnType<typeof layoutFromDom>, css: string, px: number, py: number) {
  const values = css.slice("matrix3d(".length, -1).split(",").map(Number);
  const v = new Vector4(px, py, 0, 1).applyMatrix4(new Matrix4().fromArray(values));
  const x = l.left + l.w / 2 + v.x / v.w - l.stageW / 2;
  const y = l.top + l.h / 2 + v.y / v.w - l.stageH / 2;
  const k = l.perspective / (l.perspective - v.z / v.w);
  return [l.stageW / 2 + x * k, l.stageH / 2 + y * k];
}

describe("iPad motion", () => {
  it("raises in about 0.45 s with a small overshoot, then rests flat", () => {
    const c = freshClock();
    syncClock(true, 0, false, c);
    const samples = Array.from({ length: 46 }, (_, i) => progressAt(c, i * 10));
    expect(samples[0]).toBe(0);
    expect(Math.max(...samples)).toBeGreaterThan(1);
    expect(Math.max(...samples)).toBeLessThan(1.06);
    expect(progressAt(c, OPEN_MS)).toBeCloseTo(1, 6);
    expect(isSettled(c, OPEN_MS)).toBe(true);
    const pose = poseAt(c, OPEN_MS, blankPose());
    const l = layoutFromDom(1440, 900, 177, 70, 1086, 754, 23);
    expect(domTransform(l, pose, screenMatrix(l, pose, new Matrix4()))).toBe("none");
  });

  it("holds perfectly still once up, so the screen never drifts", () => {
    const c = freshClock();
    syncClock(true, 0, false, c);
    const l = layoutFromDom(1440, 900, 177, 70, 1086, 754, 23);
    for (let t = OPEN_MS; t < OPEN_MS + 8000; t += 97) {
      const p = poseAt(c, t);
      expect(domTransform(l, p, screenMatrix(l, p, new Matrix4()))).toBe("none");
    }
  });

  it("a close part-way through the raise lowers from where it was", () => {
    const c = freshClock();
    syncClock(true, 0, false, c);
    const mid = progressAt(c, 120);
    syncClock(false, 120, false, c);
    expect(progressAt(c, 120)).toBeCloseTo(mid, 6);
    expect(isGone(c, 120 + CLOSE_MS)).toBe(true);
  });

  it("reduced motion only fades", () => {
    const c = freshClock();
    syncClock(true, 0, true, c);
    const p = poseAt(c, FADE_MS / 2);
    expect(p.opacity).toBeCloseTo(0.5, 6);
    expect([p.y, p.z, p.rx, p.ry, p.rz]).toEqual([0, 0, 0, 0, 0]);
  });

  it("the DOM screen's CSS transform lands exactly on the 3D screen mid-raise", () => {
    const c = freshClock();
    syncClock(true, 0, false, c);
    const l = layoutFromDom(1440, 900, 177, 70, 1086, 754, 23);
    for (const t of [40, 120, 250, 380]) {
      const pose = poseAt(c, t);
      const m = screenMatrix(l, pose, new Matrix4());
      const css = domTransform(l, pose, m);
      expect(css.startsWith("matrix3d(")).toBe(true);
      for (const [px, py] of [[-543, -377], [543, -377], [-543, 377], [543, 377], [0, 0]]) {
        const a = project3d(l, m, px, py);
        const b = projectCss(l, css, px, py);
        expect(Math.abs(a[0] - b[0])).toBeLessThan(0.05);
        expect(Math.abs(a[1] - b[1])).toBeLessThan(0.05);
      }
    }
  });
});
