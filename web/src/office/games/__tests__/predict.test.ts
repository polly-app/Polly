import { describe, expect, it } from "vitest";
import { StateHistory, tt } from "../../../shared/net/games";
import { advance, BLEND_MS, createPredictor, lerpPose, mayHit, offsetAt, offsetFromPong, onSnapshot, PENDING_MS, pushSample, refused, renderBall, sampleAt, SNAP_M, tickNow, type Buffer } from "../predict";

type S = tt.TTState;
const def = tt.tableTennis;

/** A rally state: seat 1 has hit, the ball has bounced on seat 0's side and comes at seat 0. */
function incoming(tick = 100): S {
  const base = def.init(2);
  return {
    ...base,
    tick,
    phase: "rally",
    ball: { p: [-1.2, 1.0, 0.05], v: [-5, -0.3, 0], live: true },
    rules: { ...base.rules, lastHitter: 1, serving: false, bounces: [1, 0] },
  };
}

/** A paddle pose standing where the incoming ball crosses seat 0's paddle plane. */
function waiting(): tt.PaddlePose {
  let s = incoming();
  while (s.ball.p[0] > -1.72) s = def.step(s, [null, null]).s;
  return { p: [-1.72, s.ball.p[1], s.ball.p[2]], n: [1, 0, 0], v: [3, 0, 0] };
}

function stepN(s: S, n: number): S {
  for (let i = 0; i < n; i++) s = def.step(s, [null, null]).s;
  return s;
}

describe("prediction and correction", () => {
  it("predicts a snapshot forward to the server tick now", () => {
    const p = createPredictor();
    const snap = incoming();
    expect(onSnapshot(p, snap, 106, null, 0)).toBe("first");
    expect(p.s).toEqual(stepN(snap, 6));
  });

  it("blends a small error out over BLEND_MS and snaps a big one", () => {
    const p = createPredictor();
    const snap = incoming();
    onSnapshot(p, snap, 103, null, 0);
    // The server's path drifted a little: 5 cm sideways.
    const near: S = { ...stepN(snap, 3), ball: { ...stepN(snap, 3).ball, p: [stepN(snap, 3).ball.p[0], 1.0, 0.1] } };
    expect(onSnapshot(p, near, 103, null, 1000)).toBe("blend");
    const drawn = renderBall(p, 1000) as tt.Vec3;
    const pred = stepN(snap, 3).ball.p;
    expect(Math.hypot(drawn[0] - pred[0], drawn[1] - pred[1], drawn[2] - pred[2])).toBeLessThan(1e-9); // no visible jump
    expect(Math.hypot(...offsetAt(p, 1000 + BLEND_MS))).toBe(0);
    expect(Math.hypot(...offsetAt(p, 1000 + BLEND_MS / 2))).toBeGreaterThan(0);
    // A big error (a different path entirely) snaps.
    const far: S = { ...near, ball: { ...near.ball, p: [near.ball.p[0] + SNAP_M + 0.3, 1, 0] } };
    expect(onSnapshot(p, far, 103, null, 2000)).toBe("snap");
    expect(renderBall(p, 2000)).toEqual(far.ball.p);
  });

  it("finds its own hit, applies it at once and returns the claim", () => {
    const p = createPredictor();
    const snap = incoming();
    onSnapshot(p, snap, 100, null, 0);
    const pose = waiting();
    let claim = null;
    for (let t = 101; t < 130 && !claim; t++) claim = advance(p, t, { seat: 0, pose }, pose, t);
    expect(claim).not.toBeNull();
    expect(p.s!.ball.v[0]).toBeGreaterThan(0);
    expect(p.s!.rules.lastHitter).toBe(0);
    expect(p.pending?.claim).toBe(claim);
    // The server's own check accepts the claim against its states.
    const h = new StateHistory<S, tt.PaddlePose>(def.historyTicks);
    let s = snap;
    h.push(s.tick, s);
    while (s.tick < claim!.tick + 2) {
      h.setInputs(s.tick, [pose, null]);
      s = def.step(s, [pose, null]).s;
      h.push(s.tick, s);
    }
    expect(def.checkClaim(h, 0, claim!).ok).toBe(true);
  });

  it("keeps a pending hit through snapshots that do not have it yet, and drops it when refused", () => {
    const p = createPredictor();
    const snap = incoming();
    onSnapshot(p, snap, 100, null, 0);
    const pose = waiting();
    let claim = null;
    for (let t = 101; t < 130 && !claim; t++) claim = advance(p, t, { seat: 0, pose }, pose, 10);
    const hitTick = claim!.tick;
    // A snapshot from before the hit: re-predicted with the hit put back in.
    expect(onSnapshot(p, stepN(snap, hitTick - 100 - 1), hitTick + 3, { seat: 0, pose }, 20)).not.toBe("kept");
    expect(p.s!.ball.v[0]).toBeGreaterThan(0);
    // One sent after the hit tick that does not have it: not used.
    const late = stepN(snap, hitTick - 100 + 2);
    expect(onSnapshot(p, late, hitTick + 4, { seat: 0, pose }, 30)).toBe("kept");
    expect(p.s!.ball.v[0]).toBeGreaterThan(0);
    // Refused: the next snapshot rolls back to the server's path (the ball going past).
    refused(p, hitTick);
    expect(p.pending).toBeNull();
    onSnapshot(p, late, hitTick + 4, { seat: 0, pose }, 40);
    expect(p.s!.ball.v[0]).toBeLessThan(0);
  });

  it("gives up on a claim the server never answers", () => {
    const p = createPredictor();
    const snap = incoming();
    onSnapshot(p, snap, 100, null, 0);
    p.pending = { claim: { tick: 101, pose: { p: [0, 0, 0], n: [1, 0, 0] }, vel: [0, 0, 0] }, seat: 0, at: 0 };
    expect(onSnapshot(p, stepN(snap, 5), 105, null, PENDING_MS + 1)).not.toBe("kept");
    expect(p.pending).toBeNull();
  });

  it("an accepted hit clears the pending claim", () => {
    const p = createPredictor();
    p.pending = { claim: { tick: 101, pose: { p: [0, 0, 0], n: [1, 0, 0] }, vel: [0, 0, 0] }, seat: 0, at: 0 };
    const snap = incoming(102);
    onSnapshot(p, { ...snap, rules: { ...snap.rules, lastHitter: 0 } }, 102, null, 10);
    expect(p.pending).toBeNull();
  });

  it("mayHit mirrors the server's turn rules", () => {
    const s = incoming();
    expect(mayHit(s, 0)).toBe(true);
    expect(mayHit(s, 1)).toBe(false);
    expect(mayHit({ ...s, ball: { ...s.ball, v: [5, 0, 0] } }, 0)).toBe(false);
    expect(mayHit({ ...s, phase: "toss", rules: { ...s.rules, server: 1 } }, 1)).toBe(true);
    expect(mayHit({ ...s, phase: "toss", rules: { ...s.rules, server: 1 } }, 0)).toBe(false);
    expect(mayHit({ ...s, ball: { ...s.ball, live: false } }, 0)).toBe(false);
  });
});

describe("buffers and clock", () => {
  it("interpolates by tick and holds at the ends", () => {
    const buf: Buffer<number> = [];
    pushSample(buf, 10, 0);
    pushSample(buf, 12, 10);
    pushSample(buf, 11, 99); // older: ignored
    const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
    expect(sampleAt(buf, 11, lerp)).toBe(5);
    expect(sampleAt(buf, 5, lerp)).toBe(0);
    expect(sampleAt(buf, 50, lerp)).toBe(10);
    expect(sampleAt([], 1, lerp)).toBeNull();
    for (let i = 13; i < 40; i++) pushSample(buf, i, i);
    expect(buf.length).toBe(12);
  });

  it("blends paddle faces to unit length", () => {
    const a: tt.PaddlePose = { p: [0, 0, 0], n: [1, 0, 0], v: [0, 0, 0] };
    const b: tt.PaddlePose = { p: [0, 0, 2], n: [0, 0, 1], v: [0, 0, 0] };
    const m = lerpPose(a, b, 0.5);
    expect(m.p).toEqual([0, 0, 1]);
    expect(Math.hypot(...m.n)).toBeCloseTo(1, 9);
  });

  it("estimates the server tick from a snapshot and the clock offset", () => {
    const offset = offsetFromPong(10_000, 0, 100); // round trip 100 ms: server was 10_050 at local 100
    expect(offset).toBe(9_950);
    expect(tickNow(600, 10_000, offset, 150)).toBeCloseTo(600 + 6, 9); // 100 ms later = 6 ticks
  });
});
