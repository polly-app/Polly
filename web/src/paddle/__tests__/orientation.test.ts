import { describe, expect, it } from "vitest";
import { tt } from "../../shared/net/games";
import { quatAxisAngle, quatMul } from "../../shared/net/games/vec";
import { relative, SEND_MS, shouldSend, turnBetween } from "../orientation";

describe("phone orientation", () => {
  it("sends the turn relative to calibration, which the server maps like the calibrated phone", () => {
    const calib = tt.deviceEulerToQuat(40, 85, -3);
    const now = quatMul(calib, quatAxisAngle([0, 1, 0], -0.3));
    const viaRelative = tt.phonePose(0, relative(now, calib), [0, 0, 0, 1]);
    const direct = tt.phonePose(0, now, calib);
    viaRelative.p.forEach((v, i) => expect(v).toBeCloseTo(direct.p[i], 9));
    viaRelative.n.forEach((v, i) => expect(v).toBeCloseTo(direct.n[i], 9));
  });

  it("sends at most 30 Hz and only on change", () => {
    const r = { q: [0, 0, 0, 1] as const, rate: [0, 0, 0] as const };
    expect(shouldSend(null, r, 0)).toBe(true);
    const last = { r, at: 0 };
    const turned = { q: quatAxisAngle([0, 1, 0], 0.05), rate: [0, 0, 0] as const };
    expect(shouldSend(last, turned, SEND_MS / 2)).toBe(false);
    expect(shouldSend(last, turned, SEND_MS)).toBe(true);
    expect(shouldSend(last, r, SEND_MS * 3)).toBe(false); // still
    expect(shouldSend(last, { q: r.q, rate: [0, 50, 0] }, SEND_MS)).toBe(true); // a swing starts
    expect(turnBetween(r.q, turned.q)).toBeCloseTo(0.05, 9);
  });
});
