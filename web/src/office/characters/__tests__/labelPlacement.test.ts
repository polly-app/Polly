import { describe, expect, it } from "vitest";
import { placeTags, stepHold, TAG_HOLD_S } from "../labelVisibility";

describe("name tags hold still", () => {
  it("flips a held flag only once the new answer has lasted, and forgets a blip", () => {
    let h = { on: false, held: 0 };
    h = stepHold(h, true, 0.1);
    expect(h.on).toBe(false);
    // A one-frame blip back resets the wait.
    h = stepHold(h, false, 0.016);
    expect(h).toEqual({ on: false, held: 0 });
    for (let t = 0; t < TAG_HOLD_S - 0.05; t += 0.05) h = stepHold(h, true, 0.05);
    expect(h.on).toBe(false);
    h = stepHold(h, true, 0.1);
    expect(h).toEqual({ on: true, held: 0 });
    // Nothing to change: the same object, so the layer writes nothing.
    expect(stepHold(h, true, 0.016)).toBe(h);
  });

  it("keeps the first tag's spot, lifts a clashing one, and crowds out a third", () => {
    const tag = (x: number, lifted = false) => ({ x, y: 100, w: 120, h: 24, lifted });
    const [a, b, c] = placeTags([tag(200), tag(230), tag(260)]);
    expect(a).toEqual({ y: 100, lifted: false, crowded: false, wantLift: false });
    expect(b).toEqual({ y: 72, lifted: true, crowded: false, wantLift: true });
    expect(c.crowded).toBe(true);
    // Apart, nobody moves.
    expect(placeTags([tag(0), tag(400)]).map((p) => p.lifted)).toEqual([false, false]);
  });

  it("leaves a lifted tag up while it is free there, and says when its own spot is free again", () => {
    const [p] = placeTags([{ x: 0, y: 100, w: 120, h: 24, lifted: true }]);
    expect(p).toEqual({ y: 72, lifted: true, crowded: false, wantLift: false });
  });
});
