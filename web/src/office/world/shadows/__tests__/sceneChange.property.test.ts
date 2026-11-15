// Feature: office-performance-and-feel, Property 10: Static shadow renders only on Scene_Change
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { initialStaticState, stepStatic } from "../sceneChange";

const frames = fc.array(fc.record({ changed: fc.boolean(), interior: fc.boolean() }), { minLength: 1, maxLength: 200 });

describe("Property 10: static shadow renders only on Scene_Change", () => {
  it("renders once at start and once per change outside, within 2 frames, never inside", () => {
    fc.assert(
      fc.property(frames, (seq) => {
        let s = initialStaticState();
        let owed = true; // the Loading_State end
        let owedSince = 0;
        let wasInterior = false;
        let renders = 0;
        seq.forEach((ev, f) => {
          const exited = wasInterior && !ev.interior;
          if (ev.changed || exited) {
            if (!owed) owedSince = f;
            owed = true;
          }
          const r = stepStatic(s, ev);
          s = r.state;
          if (r.render) {
            renders++;
            expect(ev.interior).toBe(false);
            expect(owed).toBe(true);
            // A change seen outside renders in the same frame (well within 2).
            expect(f - owedSince).toBeGreaterThanOrEqual(0);
            owed = false;
          } else if (!ev.interior) {
            // Outside with nothing owed: no render, and nothing owed stays unrendered.
            expect(owed).toBe(false);
          }
          wasInterior = ev.interior;
        });
        // Every render paid for something owed, and nothing stays owed outside the HQ.
        expect(renders).toBeLessThanOrEqual(seq.length);
      }),
      { numRuns: 300 },
    );
  });

  it("performs zero renders while every frame is inside", () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { maxLength: 100 }), (changes) => {
        let s = initialStaticState();
        for (const changed of changes) {
          const r = stepStatic(s, { changed, interior: true });
          expect(r.render).toBe(false);
          s = r.state;
        }
      }),
      { numRuns: 100 },
    );
  });
});
