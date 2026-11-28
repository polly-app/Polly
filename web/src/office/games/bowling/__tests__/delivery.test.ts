// The bowler's delivery (games/bowling/delivery.ts): the ball is held until the release, the feet
// only move toward the foul line and stop short of it, and the body ends standing straight.

import { describe, expect, it } from "vitest";
import { ADDRESS, ADDRESS_Y, bodyX, DELIVERY_T, deliveryAt, HAND_SIDE, RELEASE_T } from "../delivery";
import { feelOf } from "../../darts/local";
import { sway } from "../../darts/DartsHud";

describe("the delivery", () => {
  it("starts at the address with the ball held at the waist", () => {
    const f = deliveryAt(0);
    expect(f.y).toBeCloseTo(ADDRESS_Y, 6);
    expect(f.holding).toBe(true);
    expect(f.arm).toBeCloseTo(ADDRESS.arm, 6);
    expect(f.lunge).toBe(0);
  });

  it("lets the ball go at the release, low and forward", () => {
    expect(deliveryAt(RELEASE_T - 0.01).holding).toBe(true);
    expect(deliveryAt(RELEASE_T).holding).toBe(false);
    const f = deliveryAt(RELEASE_T);
    expect(f.arm).toBeGreaterThan(0);
    expect(f.arm).toBeLessThan(0.6);
    expect(f.lunge).toBeGreaterThan(0.9);
  });

  it("swings the arm back before it comes through", () => {
    let low = Infinity;
    for (let t = 0; t < RELEASE_T; t += 0.02) low = Math.min(low, deliveryAt(t).arm);
    expect(low).toBeLessThan(-1);
  });

  it("only walks toward the foul line and stops behind it", () => {
    let prev = -Infinity;
    for (let t = 0; t <= DELIVERY_T; t += 0.02) {
      const y = deliveryAt(t).y;
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(y).toBeLessThan(0);
      prev = y;
    }
  });

  it("ends standing straight", () => {
    const f = deliveryAt(DELIVERY_T + 0.1);
    expect(f.arm).toBeCloseTo(0, 6);
    expect(f.lunge).toBeCloseTo(0, 6);
    expect(f.lean).toBeCloseTo(0, 6);
    expect(f.clip).toBe("idle");
  });

  it("stands the body left of the ball's line, the ball in the right hand", () => {
    expect(bodyX(0.2)).toBeCloseTo(0.2 - HAND_SIDE, 9);
  });
});

describe("darts feel", () => {
  it("calls a clean throw clean and the extremes off", () => {
    expect(feelOf(0.62, 0.1).tone).toBe("good");
    expect(feelOf(0.3, 0.1).text).toMatch(/soft/);
    expect(feelOf(0.95, 0.1).text).toMatch(/hard/);
    expect(feelOf(0.62, 0.6).tone).toBe("off");
  });

  it("sways only a few millimetres", () => {
    for (let t = 0; t < 30; t += 0.37) {
      const [x, y] = sway(t);
      expect(Math.hypot(x, y)).toBeLessThan(0.01);
    }
  });
});
