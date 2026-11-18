import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tt } from "..";
import { quatAxisAngle, quatMul, quatNormalize, quatRotate, type Quat, type Vec3 } from "../vec";

const close = (a: readonly number[], b: readonly number[], d = 6) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], d));

describe("paddle boxes", () => {
  it("sit behind each end line, mirrored", () => {
    const a = tt.paddleBox(0);
    const b = tt.paddleBox(1);
    expect(a.max[0]).toBeCloseTo(-(tt.TABLE_HALF_L + tt.BOX_BEHIND_MIN), 9);
    expect(a.min[0]).toBeCloseTo(-(tt.TABLE_HALF_L + tt.BOX_BEHIND_MAX), 9);
    close(b.min, [-a.max[0], a.min[1], a.min[2]], 9);
    close(b.max, [-a.min[0], a.max[1], a.max[2]], 9);
    expect(a.min[1]).toBe(tt.BOX_MIN_Y);
    expect(a.max[2]).toBe(tt.BOX_HALF_Z);
  });

  it("clamp any point into the box", () => {
    fc.assert(
      fc.property(fc.constantFrom<tt.Seat>(0, 1), fc.tuple(fc.double({ min: -9, max: 9, noNaN: true }), fc.double({ min: -9, max: 9, noNaN: true }), fc.double({ min: -9, max: 9, noNaN: true })), (seat, p) => {
        const q = tt.clampToBox(seat, p);
        expect(tt.inBox(seat, q)).toBe(true);
        if (tt.inBox(seat, p)) expect(q).toEqual(p);
      }),
    );
  });

  it("rest poses are in their boxes, facing the opponent", () => {
    for (const seat of [0, 1] as const) {
      const r = tt.restPose(seat);
      expect(tt.inBox(seat, r.p)).toBe(true);
      expect(Math.sign(r.n[0])).toBe(tt.facing(seat));
    }
  });
});

describe("mouse", () => {
  it("maps the view's corners to the box, with the player's right on screen right", () => {
    for (const seat of [0, 1] as const) {
      const f = tt.facing(seat);
      const bl = tt.mouseToPose(seat, 0, 0);
      const tr = tt.mouseToPose(seat, 1, 1);
      expect(bl.p[1]).toBe(tt.BOX_MIN_Y);
      expect(tr.p[1]).toBe(tt.BOX_MAX_Y);
      // The player's right is (0, 0, facing).
      expect(tr.p[2]).toBeCloseTo(f * tt.BOX_HALF_Z, 9);
      expect(bl.p[2]).toBeCloseTo(-f * tt.BOX_HALF_Z, 9);
      expect(tt.inBox(seat, bl.p) && tt.inBox(seat, tr.p)).toBe(true);
      const mid = tt.mouseToPose(seat, 0.5, 0.5);
      expect(mid.p[2]).toBeCloseTo(0, 9);
      close(mid.v, [0, 0, 0], 12);
    }
  });

  it("turns the face toward the way the paddle moves", () => {
    // Seat 0 moving to its right (+z): the face turns right (+z).
    expect(tt.mouseToPose(0, 0.5, 0.5, [0, 0, 4]).n[2]).toBeGreaterThan(0.2);
    expect(tt.mouseToPose(0, 0.5, 0.5, [0, 0, -4]).n[2]).toBeLessThan(-0.2);
    // Seat 1's right is -z.
    expect(tt.mouseToPose(1, 0.5, 0.5, [0, 0, -4]).n[2]).toBeLessThan(-0.2);
    // Moving up lifts the face.
    expect(tt.mouseToPose(0, 0.5, 0.5, [0, 3, 0]).n[1]).toBeGreaterThan(tt.mouseToPose(0, 0.5, 0.5).n[1]);
  });

  it("a faster swipe pushes forward harder and lunges toward the net", () => {
    const slow = tt.mouseToPose(0, 0.5, 0.5, [0, 0, 1]);
    const fast = tt.mouseToPose(0, 0.5, 0.5, [0, 0, 5]);
    expect(fast.v[0]).toBeGreaterThan(slow.v[0]);
    expect(slow.v[0]).toBeGreaterThan(0);
    expect(fast.p[0]).toBeGreaterThan(slow.p[0]);
    expect(tt.inBox(0, tt.mouseToPose(0, 0.5, 0.5, [0, 0, 50]).p)).toBe(true);
    expect(tt.mouseToPose(1, 0.5, 0.5, [0, 0, 5]).v[0]).toBeLessThan(0);
  });

  it("keeps the face a unit vector and the speed capped", () => {
    fc.assert(
      fc.property(fc.double({ min: -1, max: 2, noNaN: true }), fc.double({ min: -1, max: 2, noNaN: true }), fc.tuple(fc.double({ min: -40, max: 40, noNaN: true }), fc.double({ min: -40, max: 40, noNaN: true }), fc.double({ min: -40, max: 40, noNaN: true })), (u, w, v) => {
        for (const seat of [0, 1] as const) {
          const p = tt.mouseToPose(seat, u, w, v);
          expect(Math.hypot(...p.n)).toBeCloseTo(1, 9);
          expect(Math.hypot(...p.v)).toBeLessThanOrEqual(tt.PADDLE_MAX_SPEED + 1e-9);
          expect(tt.inBox(seat, p.p)).toBe(true);
        }
      }),
    );
  });
});

describe("VelocityTracker", () => {
  it("averages over the last 3 samples", () => {
    const t = new tt.VelocityTracker();
    expect(t.push([0, 1, 0], 0)).toEqual([0, 0, 0]);
    close(t.push([0, 1, 0.1], 0.1), [0, 0, 1]);
    close(t.push([0, 1, 0.3], 0.2), [0, 0, 1.5]);
    // The first sample drops out.
    close(t.push([0, 1, 0.3], 0.3), [0, 0, 1]);
  });

  it("starts over when time goes back, and caps the speed", () => {
    const t = new tt.VelocityTracker();
    t.push([0, 0, 0], 1);
    expect(t.push([0, 0, 5], 0.5)).toEqual([0, 0, 0]);
    expect(Math.hypot(...t.push([0, 0, 50], 0.6))).toBeCloseTo(tt.PADDLE_MAX_SPEED, 9);
    t.reset();
    expect(t.velocity()).toEqual([0, 0, 0]);
  });
});

describe("phone", () => {
  it("turns DeviceOrientation angles into the spec's frame", () => {
    close(tt.deviceEulerToQuat(0, 0, 0), [0, 0, 0, 1]);
    // beta 90: the phone stands upright, its top (device +y) pointing up (earth +z).
    close(quatRotate(tt.deviceEulerToQuat(0, 90, 0), [0, 1, 0]), [0, 0, 1]);
    // alpha 90 with the phone flat: its top turns from north (+y) to west (-x).
    close(quatRotate(tt.deviceEulerToQuat(90, 0, 0), [0, 1, 0]), [-1, 0, 0]);
    // gamma 90: the phone rolls right, its screen (device +z) facing east (+x).
    close(quatRotate(tt.deviceEulerToQuat(0, 0, 90), [0, 0, 1]), [1, 0, 0]);
  });

  const quat = fc.tuple(fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true })).filter((q) => Math.hypot(...q) > 0.1).map((q) => quatNormalize(q));

  it("reads the turn relative to the calibration pose, whatever that pose is", () => {
    fc.assert(
      fc.property(quat, fc.double({ min: -1.2, max: 1.2, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), (calib, yaw, pitch) => {
        // Turn right about the device's up (-yaw about +y turns the back, -z, toward +x), then tilt up.
        const local = quatMul(quatAxisAngle([0, 1, 0], -yaw), quatAxisAngle([1, 0, 0], pitch));
        const t = tt.phoneTurn(quatMul(calib, local), calib);
        expect(t.yaw).toBeCloseTo(yaw, 6);
        expect(t.pitch).toBeCloseTo(pitch, 6);
      }),
    );
  });

  it("at the calibration pose: centre, face forward, no swing", () => {
    const q: Quat = tt.deviceEulerToQuat(30, 80, -5);
    for (const seat of [0, 1] as const) {
      const p = tt.phonePose(seat, q, q);
      expect(p.p[2]).toBeCloseTo(0, 9);
      expect(Math.sign(p.n[0])).toBe(tt.facing(seat));
      close(p.v, [0, 0, 0], 12);
      close(p.n, tt.restPose(seat).n, 9);
    }
  });

  it("turning right moves the paddle and its face to the player's right", () => {
    const calib = tt.deviceEulerToQuat(10, 85, 0);
    const right = quatMul(calib, quatAxisAngle([0, 1, 0], -0.4));
    for (const seat of [0, 1] as const) {
      const f = tt.facing(seat);
      const p = tt.phonePose(seat, right, calib);
      expect(p.p[2] * f).toBeGreaterThan(0.4);
      expect(p.n[2] * f).toBeGreaterThan(0.1);
      expect(tt.inBox(seat, p.p)).toBe(true);
    }
  });

  it("swing speed comes from the rotation rate, along the face, capped", () => {
    const q = tt.deviceEulerToQuat(0, 90, 0);
    const slow = tt.phonePose(0, q, q, [0, 200, 0]);
    const fast = tt.phonePose(0, q, q, [300, 400, 0]);
    expect(Math.hypot(...slow.v)).toBeCloseTo(200 * (Math.PI / 180) * tt.PHONE_ARM, 6);
    expect(Math.hypot(...fast.v)).toBeCloseTo(Math.min(500 * (Math.PI / 180) * tt.PHONE_ARM, tt.PADDLE_MAX_SPEED), 6);
    expect(slow.v[0]).toBeGreaterThan(0);
    expect(fast.p[0]).toBeGreaterThan(slow.p[0]); // lunges further
    expect(Math.hypot(...tt.phonePose(0, q, q, [4000, 4000, 4000]).v)).toBeCloseTo(tt.PADDLE_MAX_SPEED, 9);
  });
});

it("vec quatRotate agrees with a hand rotation", () => {
  const v: Vec3 = quatRotate(quatAxisAngle([0, 0, 1], Math.PI / 2), [1, 0, 0]);
  close(v, [0, 1, 0]);
});
