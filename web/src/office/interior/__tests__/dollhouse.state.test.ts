// Feature: hq-ceo-office-dollhouse-amenity, Property 10: The Dollhouse state machine keeps its invariants
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type DollEvent, type DollMode, type ModeCtx, isDollhouse, rideStartAllowed, step, worldRequestAllowed } from "../dollhouseState";

const EVENTS: readonly DollEvent[] = ["worldRequest", "exploreRequest", "focus", "enter", "exit", "rideStart", "rideEnd", "errorExit"];
const events = (kinds: readonly DollEvent[] = EVENTS) => fc.array(fc.constantFrom(...kinds), { maxLength: 60 });

/** Any state that satisfies the invariant `ride => interiorActive && mode === "explore"`. */
const validCtx: fc.Arbitrary<ModeCtx> = fc
  .record({
    mode: fc.constantFrom<DollMode>("explore", "world"),
    interiorActive: fc.boolean(),
    ride: fc.boolean(),
  })
  .map((c) => (c.ride && (!c.interiorActive || c.mode !== "explore") ? { ...c, ride: false } : c));

const invariant = (c: ModeCtx) => !c.ride || (c.interiorActive && c.mode === "explore");

describe("Property 10: the Dollhouse state machine", () => {
  it("keeps the invariant and the derived Dollhouse after every step", () => {
    fc.assert(
      fc.property(validCtx, events(), (start, sequence) => {
        let c = start;
        for (const e of sequence) {
          c = step(c, e);
          expect(invariant(c)).toBe(true);
          expect(isDollhouse(c.mode, c.interiorActive)).toBe(c.interiorActive && c.mode === "world");
        }
      }),
      { numRuns: 300 },
    );
  });

  it("ignores a world request exactly when it is the Ride_Gate, and otherwise sets the world mode", () => {
    fc.assert(
      fc.property(validCtx, (c) => {
        const next = step(c, "worldRequest");
        if (c.interiorActive && c.ride) {
          expect(worldRequestAllowed(c)).toBe(false);
          expect(next).toEqual(c);
        } else {
          expect(worldRequestAllowed(c)).toBe(true);
          expect(next).toEqual({ ...c, mode: "world" });
        }
      }),
      { numRuns: 200 },
    );
  });

  it("starts a ride only inside the HQ, in explore mode, with no ride running", () => {
    fc.assert(
      fc.property(validCtx, (c) => {
        const next = step(c, "rideStart");
        const allowed = c.interiorActive && c.mode === "explore" && !c.ride;
        expect(rideStartAllowed(c)).toBe(allowed);
        expect(next).toEqual(allowed ? { ...c, ride: true } : c);
      }),
      { numRuns: 200 },
    );
  });

  it("changes nothing on enter or exit while in the world mode, and nothing on exit during a ride", () => {
    fc.assert(
      fc.property(validCtx, (c) => {
        if (c.mode === "world") {
          expect(step(c, "enter")).toEqual(c);
          expect(step(c, "exit")).toEqual(c);
        }
        if (c.ride) expect(step(c, "exit")).toEqual(c);
        // Enter and exit move only the interior flag.
        const entered = step(c, "enter");
        expect(entered.mode).toBe(c.mode);
        expect(entered.ride).toBe(c.ride);
        const exited = step(c, "exit");
        expect(exited.mode).toBe(c.mode);
        expect(exited.ride).toBe(c.ride);
      }),
      { numRuns: 200 },
    );
  });

  it("leaves to outdoor explore without a ride on an interior error", () => {
    fc.assert(
      fc.property(validCtx, (c) => {
        expect(step(c, "errorExit")).toEqual({ mode: "explore", interiorActive: false, ride: false });
      }),
      { numRuns: 100 },
    );
  });

  it("matches the original mode store while the player is outdoors", () => {
    fc.assert(
      fc.property(fc.constantFrom<DollMode>("explore", "world"), events(["worldRequest", "exploreRequest", "focus"]), (mode, sequence) => {
        // The original store: a request for a mode sets it, nothing else exists.
        let model: DollMode = mode;
        let c: ModeCtx = { mode, interiorActive: false, ride: false };
        for (const e of sequence) {
          model = e === "worldRequest" ? "world" : "explore";
          c = step(c, e);
          expect(c).toEqual({ mode: model, interiorActive: false, ride: false });
        }
      }),
      { numRuns: 200 },
    );
  });

  it("walks through the lifecycle: enter, Dollhouse, back, ride, exit", () => {
    let c: ModeCtx = { mode: "explore", interiorActive: false, ride: false };
    c = step(c, "enter");
    c = step(c, "worldRequest");
    expect(isDollhouse(c.mode, c.interiorActive)).toBe(true);
    expect(step(c, "rideStart")).toEqual(c);
    c = step(c, "focus");
    c = step(c, "rideStart");
    expect(c.ride).toBe(true);
    expect(step(c, "worldRequest")).toEqual(c);
    c = step(c, "rideEnd");
    c = step(c, "exit");
    expect(c).toEqual({ mode: "explore", interiorActive: false, ride: false });
  });
});
