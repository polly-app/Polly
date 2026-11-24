import { beforeEach, describe, expect, it } from "vitest";
import { amenityStore } from "../amenityStore";
import { interiorStore } from "../interiorStore";
import { RIDE, rideAdvance, rideSample } from "../ride";

// Unit test for requirement 2.8 / 2.9 / 4.8: the Amenity setting and a ride to level 26.

/** Plays a started ride to its end the way InteriorRuntime does, without the scene. */
function finish() {
  const ride = interiorStore.get().ride;
  expect(ride).not.toBeNull();
  interiorStore.setLevel(ride!.to);
  interiorStore.markReady(ride!.to);
  let t = 0;
  while (t < RIDE.duration) t = rideAdvance(t, 0.05, interiorStore.get().ready[ride!.to] === true);
  expect(rideSample(ride!.from, ride!.path, t, false).counter).toBe(ride!.to);
  interiorStore.finishRide();
}

describe("a ride to the Amenity floor when the setting turns off", () => {
  beforeEach(() => {
    amenityStore.set(true);
    interiorStore.reset();
    interiorStore.setFloors([1, 2, 3, 4, 5], []); // five office floors, as the desk store would report
    interiorStore.enter();
    interiorStore.setLevel(3);
  });

  it("completes, and a new ride to it is then refused from elsewhere", () => {
    expect(interiorStore.startRide(26)).toBe(true);
    const started = interiorStore.get().ride!;
    expect(started.path).toEqual([4, 5, 28, 26]);

    amenityStore.set(false); // turned off mid-ride
    expect(interiorStore.get().ride).toBe(started); // the ride and its path are untouched
    finish();
    expect(interiorStore.get().level).toBe(26);
    expect(interiorStore.get().ride).toBeNull();

    // Leaving works (the floor is still listed while the player is on it)...
    expect(interiorStore.startRide(3)).toBe(true);
    finish();
    expect(interiorStore.get().level).toBe(3);

    // ...and then the floor is gone: a ride to it is refused.
    expect(interiorStore.startRide(26)).toBe(false);
    expect(interiorStore.get().ride).toBeNull();
    expect(interiorStore.startRide(27)).toBe(true);
    amenityStore.set(true);
  });

  it("skips the Amenity floor on a ride to the CEO office while the setting is off", () => {
    amenityStore.set(false);
    expect(interiorStore.startRide(27)).toBe(true);
    expect(interiorStore.get().ride!.path).toEqual([4, 5, 28, 27]);
    amenityStore.set(true);
  });

  it("refuses rides to the current level, to unknown levels, and while a ride runs", () => {
    expect(interiorStore.startRide(3)).toBe(false);
    expect(interiorStore.startRide(29)).toBe(false);
    expect(interiorStore.startRide(-1)).toBe(false);
    expect(interiorStore.startRide(2.5)).toBe(false);
    expect(interiorStore.startRide(1)).toBe(true);
    expect(interiorStore.startRide(2)).toBe(false);
  });

  it("holds the clock until the destination is ready, and shows no New badge on special floors", () => {
    interiorStore.setFloors([1, 2, 3, 4, 5], [2, 26, 27]);
    expect(interiorStore.startRide(27)).toBe(true);
    const ride = interiorStore.get().ride!;
    interiorStore.setLevel(ride.to);
    let t = 0;
    for (let i = 0; i < 200; i++) t = rideAdvance(t, 0.05, interiorStore.get().ready[27] === true);
    expect(t).toBe(RIDE.travelEnd);
    interiorStore.markReady(27);
    for (let i = 0; i < 20; i++) t = rideAdvance(t, 0.05, interiorStore.get().ready[27] === true);
    expect(t).toBe(RIDE.duration);
    interiorStore.finishRide();
    // Arrival clears no badge on a special floor; the badge of floor 2 stays.
    expect(interiorStore.get().newFloors).toEqual([2, 26, 27]);
  });
});
