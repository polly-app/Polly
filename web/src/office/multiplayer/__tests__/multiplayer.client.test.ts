import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { PeerState, Space } from "../../../shared/net";
import { DEPLOYED_SERVER, DEV_SERVER, serverUrl } from "../config";
import { createClock, createTrack, observe, push, sample, serverNow, SNAP_DISTANCE } from "../interp";
import { animFor, type Draft, REFRESH_MS, shouldSend } from "../localState";
import { spaceFor } from "../space";

const island: Space = { k: "island" };
const st = (seq: number, x: number, over: Partial<PeerState> = {}): PeerState => ({ p: [x, 0, 0], yaw: 0, anim: "walk", spd: 1.4, air: 0, sp: island, seq, ...over });

describe("interpolation", () => {
  it("is linear between the two states around render time", () => {
    const t = createTrack();
    push(t, 1000, st(1, 0));
    push(t, 1100, st(2, 1));
    expect(sample(t, 1050)?.x).toBeCloseTo(0.5);
    expect(sample(t, 900)?.x).toBe(0); // before the first: the first
    expect(sample(t, 5000)?.x).toBe(1); // past the newest: hold still
  });

  it("turns the short way round", () => {
    const t = createTrack();
    push(t, 0, st(1, 0, { yaw: 3.1 }));
    push(t, 100, st(2, 0, { yaw: -3.1 }));
    const yaw = sample(t, 50)!.yaw;
    expect(Math.abs(Math.abs(yaw) - Math.PI)).toBeLessThan(0.05);
  });

  it("snaps on a long jump or a change of space instead of sliding", () => {
    const t = createTrack();
    push(t, 0, st(1, 0));
    push(t, 100, st(2, SNAP_DISTANCE + 1));
    expect(sample(t, 50)?.x).toBe(SNAP_DISTANCE + 1);
    const u = createTrack();
    push(u, 0, st(1, 0));
    push(u, 100, st(2, 0.5, { sp: { k: "building", id: "hq", level: 2 } }));
    expect(sample(u, 50)?.sp).toEqual({ k: "building", id: "hq", level: 2 });
  });

  it("ignores out-of-order states and never leaves the segment it is in", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 5000 }), fc.double({ min: -2, max: 2, noNaN: true })), { minLength: 1, maxLength: 40 }), fc.integer({ min: -100, max: 6000 }), (steps, rt) => {
        const t = createTrack();
        steps.forEach(([time, x], i) => push(t, time, st(i + 1, x)));
        const ts = t.samples.map((s) => s.t);
        expect([...ts].sort((a, b) => a - b)).toEqual(ts);
        const v = sample(t, rt);
        const xs = t.samples.map((s) => s.s.p[0]);
        expect(v!.x).toBeGreaterThanOrEqual(Math.min(...xs) - 1e-9);
        expect(v!.x).toBeLessThanOrEqual(Math.max(...xs) + 1e-9);
      }),
    );
  });

  it("keeps the track short", () => {
    const t = createTrack();
    for (let i = 0; i < 200; i++) push(t, i * 100, st(i + 1, i * 0.1));
    sample(t, 199 * 100);
    expect(t.samples.length).toBeLessThan(15);
  });
});

describe("server clock", () => {
  it("takes the least-delayed stamp and never runs render time backwards", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 300 }), { minLength: 2, maxLength: 60 }), (delays) => {
        const c = createClock();
        let prev = -Infinity;
        let arrived = -Infinity;
        let best = -Infinity;
        delays.forEach((delay, i) => {
          // The server stamps every 100 ms; the network adds delay; one socket delivers in order.
          const local = (arrived = Math.max(arrived, i * 100 + delay));
          best = Math.max(best, 50_000 + i * 100 - local);
          observe(c, 50_000 + i * 100, local);
          const now = serverNow(c, local);
          expect(now).toBeGreaterThanOrEqual(prev);
          prev = now;
        });
        // It may ease down by at most 2 ms per second (a 6 s run: 12 ms).
        expect(c.offset).toBeGreaterThanOrEqual(best - 15);
        expect(c.offset).toBeLessThanOrEqual(best);
      }),
    );
  });
});

describe("sending", () => {
  const d = (over: Partial<Draft> = {}): Draft => ({ x: 0, y: 0, z: 0, yaw: 0, anim: "idle", spd: 0, air: 0, sp: island, ...over });

  it("sends first, then only on change, at most every 100 ms", () => {
    expect(shouldSend(null, d(), 0)).toBe(true);
    const last = { draft: d(), at: 0 };
    expect(shouldSend(last, d({ x: 1 }), 50)).toBe(false);
    expect(shouldSend(last, d({ x: 1 }), 100)).toBe(true);
    expect(shouldSend(last, d({ x: 0.005 }), 500)).toBe(false);
    expect(shouldSend(last, d({ anim: "walk" }), 100)).toBe(true);
    expect(shouldSend(last, d({ sp: { k: "building", id: "hq", level: 0 } }), 100)).toBe(true);
  });

  it("sends nothing while standing still, and refreshes while walking", () => {
    const still = { draft: d(), at: 0 };
    expect(shouldSend(still, d(), 60_000)).toBe(false);
    const walking = { draft: d({ anim: "walk", spd: 1.4 }), at: 0 };
    expect(shouldSend(walking, d({ anim: "walk", spd: 1.4 }), REFRESH_MS - 1)).toBe(false);
    expect(shouldSend(walking, d({ anim: "walk", spd: 1.4 }), REFRESH_MS)).toBe(true);
  });

  it("maps clips to the protocol's animations", () => {
    expect(animFor("run")).toBe("run");
    expect(animFor("phone")).toBe("idle");
  });
});

describe("space", () => {
  it("names the island, the HQ and towers by plot", () => {
    expect(spaceFor(false, "hq", 4)).toEqual({ k: "island" });
    expect(spaceFor(true, "hq", 4)).toEqual({ k: "building", id: "hq", level: 4 });
    expect(spaceFor(true, "plot-tower-5:dept-demo", 1)).toEqual({ k: "building", id: "plot-tower-5", level: 1 });
  });
});

describe("config", () => {
  const loc = (href: string) => {
    const u = new URL(href);
    return { protocol: u.protocol, host: u.host, origin: u.origin, port: u.port, search: u.search };
  };
  it("uses the page's own origin when the server's site serves it", () => {
    expect(serverUrl(loc("https://d2xls5n65cxffj.cloudfront.net/office.html?join=X"))).toBe("https://d2xls5n65cxffj.cloudfront.net");
    expect(serverUrl(loc("http://localhost:8787/office.html"))).toBe("http://localhost:8787");
  });
  it("lets ?server= win, and falls back to the defaults", () => {
    expect(serverUrl(loc("polly://app/office.html?server=https://x.dev/"))).toBe("https://x.dev");
    expect([DEV_SERVER, DEPLOYED_SERVER]).toContain(serverUrl(loc("polly://app/office.html")));
    expect([DEV_SERVER, DEPLOYED_SERVER]).toContain(serverUrl(loc("http://localhost:5173/office.html")));
  });
});
