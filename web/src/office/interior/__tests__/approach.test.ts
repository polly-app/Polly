// The HQ approach: when the lobby shows from outside and when the glass opens.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { APPROACH, approachStep, nearLobby, stepOpen } from "../approach";

describe("nearLobby", () => {
  it("shows under `show`, hides over `hide`, and holds in between", () => {
    expect(nearLobby(false, APPROACH.show - 1)).toBe(true);
    expect(nearLobby(false, APPROACH.show + 1)).toBe(false);
    expect(nearLobby(true, APPROACH.hide - 1)).toBe(true);
    expect(nearLobby(true, APPROACH.hide + 1)).toBe(false);
  });

  it("never flickers: at a fixed distance the answer settles after one step", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.double({ min: 0, max: 200, noNaN: true }), (was, d) => {
        const a = nearLobby(was, d);
        expect(nearLobby(a, d)).toBe(a);
      }),
      { numRuns: 200 },
    );
  });
});

describe("stepOpen", () => {
  it("moves toward the target by dt / fade and stops there", () => {
    expect(stepOpen(0, 1, APPROACH.fade / 2)).toBeCloseTo(0.5);
    expect(stepOpen(0.9, 1, APPROACH.fade)).toBe(1);
    expect(stepOpen(0.1, 0, APPROACH.fade)).toBe(0);
  });
});

describe("approachStep", () => {
  /** Runs frames of 1/60 s with the store and reveal following what the step asks. */
  function run(nearFor: number, farFor: number) {
    let shown = false;
    let revealed = false;
    let open = 0;
    const log: { shown: boolean; open: number }[] = [];
    for (let i = 0; i < nearFor + farFor; i++) {
      const s = approachStep(i < nearFor, shown, revealed, open, 1 / 60);
      // The lobby reveal takes a few frames after it is shown.
      revealed = s.show && (shown ? true : false);
      shown = s.show;
      open = s.open;
      log.push({ shown, open });
    }
    return log;
  }

  it("never opens the glass before the lobby is shown and revealed", () => {
    const log = run(120, 0);
    expect(log[0]).toEqual({ shown: true, open: 0 });
    expect(log[1].open).toBe(0);
    expect(log.at(-1)).toEqual({ shown: true, open: 1 });
  });

  it("never hides the lobby while the glass is still open", () => {
    const log = run(120, 120);
    for (const f of log) if (f.open > 0) expect(f.shown).toBe(true);
    expect(log.at(-1)).toEqual({ shown: false, open: 0 });
  });

  it("for any walk in and out, open glass always has the lobby behind it", () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 1, maxLength: 200 }), fc.array(fc.boolean(), { minLength: 1, maxLength: 200 }), (nears, reveals) => {
        let shown = false;
        let open = 0;
        nears.forEach((near, i) => {
          const revealed = shown && reveals[i % reveals.length];
          const s = approachStep(near, shown, revealed, open, 1 / 60);
          expect(s.open > 0 && !s.show).toBe(false);
          if (s.open > open) expect(shown && revealed).toBe(true);
          shown = s.show;
          open = s.open;
        });
      }),
      { numRuns: 200 },
    );
  });
});
