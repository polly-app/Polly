import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { PeerHearing } from "../hearing";
import { agentHoldsMic, agentMuteStep, CAMERA_CAP, easeGain, GAIN_EASE_MS, pickCameras, toggleMute } from "../mix";

const peer = (id: string, d: number, camera = true): PeerHearing => ({ id, d, gain: 1, subscribe: camera, camera });

describe("gain easing", () => {
  it("takes 150 ms from silent to full and never overshoots", () => {
    expect(easeGain(0, 1, GAIN_EASE_MS)).toBe(1);
    expect(easeGain(0, 1, 50)).toBeCloseTo(1 / 3, 10);
    expect(easeGain(1, 0, 75)).toBeCloseTo(0.5, 10);
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 500, noNaN: true }), (a, b, dt) => {
        const g = easeGain(a, b, dt);
        expect(g).toBeGreaterThanOrEqual(Math.min(a, b) - 1e-12);
        expect(g).toBeLessThanOrEqual(Math.max(a, b) + 1e-12);
        expect(Math.abs(g - a)).toBeLessThanOrEqual(dt / GAIN_EASE_MS + 1e-12);
      }),
    );
  });
});

describe("camera bubbles", () => {
  it("picks the nearest 8 that may show and publish a camera", () => {
    const peers = Array.from({ length: 12 }, (_, i) => peer(`p${i}`, 12 - i));
    const all = new Set(peers.map((p) => p.id));
    const picked = pickCameras(peers, all);
    expect(picked.size).toBe(CAMERA_CAP);
    expect([...picked].sort()).toEqual(["p10", "p11", "p4", "p5", "p6", "p7", "p8", "p9"]);
  });

  it("skips peers out of range and peers with no camera", () => {
    const peers = [peer("near", 1), peer("hidden", 0.5, false), peer("noCam", 2)];
    expect([...pickCameras(peers, new Set(["near", "hidden"]))]).toEqual(["near"]);
  });
});

describe("agent voice and the office mic", () => {
  it("mutes while agent voice holds the mic and restores after", () => {
    let s = { muted: false, saved: null as boolean | null };
    s = agentMuteStep(s, true);
    expect(s).toEqual({ muted: true, saved: false });
    s = agentMuteStep(s, true);
    expect(s).toEqual({ muted: true, saved: false });
    s = agentMuteStep(s, false);
    expect(s).toEqual({ muted: false, saved: null });
  });

  it("restores muted when the person was muted before", () => {
    const s = agentMuteStep(agentMuteStep({ muted: true, saved: null }, true), false);
    expect(s).toEqual({ muted: true, saved: null });
  });

  it("a toggle during agent voice changes what comes back, not the mute", () => {
    let s = agentMuteStep({ muted: true, saved: null }, true);
    s = toggleMute(s);
    expect(s).toEqual({ muted: true, saved: false });
    expect(agentMuteStep(s, false)).toEqual({ muted: false, saved: null });
  });

  it("treats off and error as agent voice not holding the mic", () => {
    expect(agentHoldsMic("off")).toBe(false);
    expect(agentHoldsMic("error")).toBe(false);
    for (const s of ["connecting", "listening", "thinking", "speaking"]) expect(agentHoldsMic(s)).toBe(true);
  });
});
