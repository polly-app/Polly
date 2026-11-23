import { beforeEach, describe, expect, it } from "vitest";
import { interiorStore } from "../interiorStore";

// The lobby is mounted and warmed while the player is still outdoors, so it reports
// Destination_Ready before the walk-in and never again (it stays mounted, pinned in the
// Floor_Cache). Walking in or out must not forget that, or a ride back down to the lobby waits
// on `ready[0]` forever.

describe("a ride back to the pre-warmed lobby", () => {
  beforeEach(() => {
    interiorStore.reset();
    interiorStore.setFloors([1, 2, 3, 4, 5], []);
    interiorStore.markReady(0); // the hidden lobby finished warming outdoors
  });

  it("finds the lobby ready after walking in", () => {
    interiorStore.enter();
    expect(interiorStore.startRide(3)).toBe(true);
    interiorStore.setLevel(3);
    interiorStore.markReady(3);
    interiorStore.finishRide();

    expect(interiorStore.startRide(0)).toBe(true);
    interiorStore.setLevel(0);
    expect(interiorStore.get().ready[0]).toBe(true);
  });

  it("keeps the lobby ready across walking out and back in", () => {
    interiorStore.enter();
    interiorStore.exit();
    interiorStore.enter();
    expect(interiorStore.get().ready[0]).toBe(true);
  });
});
