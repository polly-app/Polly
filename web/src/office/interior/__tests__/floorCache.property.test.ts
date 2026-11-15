import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EMPTY_CACHE, evict, totalBytes, touch, type CacheState } from "../floorCache";

// Feature: office-performance-and-feel, Property 23: Floor cache LRU with pins.

describe("floor cache", () => {
  it("stays within budget unless only pinned floors remain, never releases a pinned floor, releases oldest first", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 0, max: 12 }), fc.integer({ min: 1, max: 100 })), { minLength: 1, maxLength: 60 }),
        fc.integer({ min: 50, max: 400 }),
        (visits, budget) => {
          let s: CacheState = EMPTY_CACHE;
          for (const [floor, size] of visits) {
            const key = `f${floor}`;
            s = touch(s, key, size);
            const pinned = new Set([key, "f0"]);
            const before = s.order.filter((k) => !pinned.has(k));
            const { state, released } = evict(s, budget, pinned);
            for (const k of released) expect(pinned.has(k)).toBe(false);
            // Released in least-recently-visited order.
            expect(released).toEqual(before.slice(0, released.length));
            const over = totalBytes(state) > budget;
            if (over) expect(state.order.every((k) => pinned.has(k))).toBe(true);
            expect(state.order).toContain(key);
            if (s.order.includes("f0")) expect(state.order).toContain("f0");
            s = state;
          }
        },
      ),
    );
  });

  it("moves a revisited floor to the most recent end", () => {
    let s = touch(touch(touch(EMPTY_CACHE, "a", 1), "b", 1), "c", 1);
    s = touch(s, "a", 1);
    expect(s.order).toEqual(["b", "c", "a"]);
  });
});
