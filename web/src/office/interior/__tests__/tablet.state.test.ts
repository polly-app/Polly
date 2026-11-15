import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { INITIAL_TABLET, tabletReduce, type TabletEvent, type TabletState } from "../tabletState";

// Feature: hq-lobby-lift-floors (First_Spec), Property 16: The tablet follows the cabin zone

const events = fc.constantFrom<TabletEvent>("enterZone", "leaveZone", "dismiss", "rideStart", "rideDone", "move");

/** The reference model, written without the reducer. */
function model(seq: readonly TabletEvent[]) {
  let inZone = false;
  let dismissed = false;
  let ride = false;
  for (const e of seq) {
    if (e === "enterZone") inZone = true;
    else if (e === "leaveZone") {
      inZone = false;
      dismissed = false;
    } else if (e === "dismiss") dismissed = true;
    else if (e === "rideStart") ride = true;
    else if (e === "rideDone") {
      ride = false;
      dismissed = true;
    }
  }
  return { inZone, dismissed, ride, shown: inZone && !dismissed && !ride };
}

describe("tabletReduce", () => {
  it("matches the reference model after every event", () => {
    fc.assert(
      fc.property(fc.array(events, { maxLength: 60 }), (seq) => {
        let s: TabletState = INITIAL_TABLET;
        const done: TabletEvent[] = [];
        for (const e of seq) {
          done.push(e);
          const before = s;
          s = tabletReduce(s, e);
          expect(s).toEqual(model(done));
          if (e === "move") expect(s.shown).toBe(before.shown);
          if (e === "rideStart" && before.ride) expect(s).toBe(before); // refused while a ride runs
          if (before.ride) expect(s.shown).toBe(false); // hidden for the whole ride
        }
      }),
      { numRuns: 200 },
    );
  });

  it("hides on dismiss, stays hidden after a ride in the cabin, shows again after leaving and re-entering", () => {
    let s = tabletReduce(INITIAL_TABLET, "enterZone");
    expect(s.shown).toBe(true);
    s = tabletReduce(s, "rideStart");
    expect(s.shown).toBe(false);
    s = tabletReduce(s, "rideDone");
    expect(s.shown).toBe(false);
    s = tabletReduce(tabletReduce(s, "leaveZone"), "enterZone");
    expect(s.shown).toBe(true);
  });
});
