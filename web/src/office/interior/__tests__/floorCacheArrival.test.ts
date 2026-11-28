import { describe, expect, it } from "vitest";
import { floorKey } from "../floorKey";
import { cachedFloors, EMPTY_CACHE } from "../floorCache";
import { shellMaterial } from "../shellMaterials";

// Feature: office-performance-and-feel, task 16.6: arriving at a cached floor builds nothing.

const at = (level: number, pending: number | null = null) => ({ level, seed: 1000, pending, listed: () => true });

describe("cached floor arrival", () => {
  it("keeps the destination mounted from the start of the ride to the arrival, and keeps visited floors", () => {
    let s = cachedFloors(EMPTY_CACHE, at(0));
    s = cachedFloors(s, at(0, 3)); // ride to 3 starts: 3 mounts hidden at once
    expect(s.order).toContain(floorKey(3, 1000));
    s = cachedFloors(s, at(3, 3)); // doors closed, floor swapped
    s = cachedFloors(s, at(3)); // ride over
    s = cachedFloors(s, at(3, 0));
    s = cachedFloors(s, at(0));
    // The lobby and floor 3 are both still mounted: going back to 3 remounts nothing.
    expect(s.order).toEqual([floorKey(3, 1000), floorKey(0, 1000)]);
  });

  it("drops floors of another seed", () => {
    const s = cachedFloors(cachedFloors(EMPTY_CACHE, at(5)), { ...at(5), seed: 7 });
    expect(s.order).toEqual([floorKey(5, 7)]);
  });

  it("serves the shared materials from their caches: no new Material on a second floor", () => {
    expect(shellMaterial("plaster")).toBe(shellMaterial("plaster"));
    expect(shellMaterial("glass")).toBe(shellMaterial("glass"));
    expect(shellMaterial("slats")).toBe(shellMaterial("slats"));
  });

});
