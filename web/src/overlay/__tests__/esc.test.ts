import { describe, expect, it } from "vitest";
import { reduceInk } from "../ink/store";
import { bodyOpen, initialNotch, reduceNotch, type NotchEvent, type NotchState } from "../notch/reducer";

const ev = (e: unknown) => e as NotchEvent;

const speaking = (): NotchState => {
  let s = reduceNotch(initialNotch, { type: "companion.ptt", action: "down" });
  s = reduceNotch(s, { type: "companion.ptt", action: "up" });
  s = reduceNotch(s, ev({ type: "companion.live.state", state: "speaking" }));
  return reduceNotch(s, ev({ type: "companion.live.transcript", role: "voice", text: "Here is the long answer" }));
};

describe("Esc twice stops everything", () => {
  it("the first Esc asks for a second, and the hint opens the body even when folded", () => {
    let s = reduceNotch(speaking(), { type: "notch.fold" });
    expect(bodyOpen(s)).toBe(false);
    s = reduceNotch(s, { type: "companion.esc.armed" });
    expect(s.armed).toBe(true);
    expect(bodyOpen(s)).toBe(true);
    expect(reduceNotch(s, { type: "companion.esc.disarm" }).armed).toBe(false);
  });

  it("an Esc with nothing of Polly showing does nothing", () => {
    expect(reduceNotch(initialNotch, { type: "companion.esc.armed" }).armed).toBe(false);
  });

  it("the second Esc goes quiet and ignores the stopped turn's late words until the next key-down", () => {
    let s = reduceNotch(speaking(), { type: "companion.stopAll" });
    expect(s.phase).toBe("idle");
    expect(s.captions.lines).toHaveLength(0);
    s = reduceNotch(s, ev({ type: "companion.live.state", state: "speaking" }));
    s = reduceNotch(s, ev({ type: "companion.live.transcript", role: "voice", text: "late" }));
    expect(s.phase).toBe("idle");
    expect(s.captions.lines).toHaveLength(0);
    expect(reduceNotch(s, { type: "companion.ptt", action: "down" }).phase).toBe("listening");
  });

  it("the marks go too", () => {
    const live = { phase: "live" as const, strokes: [[{ x: 0, y: 0 }, { x: 50, y: 0 }]], length: 50 };
    expect(reduceInk(live, { type: "companion.stopAll" })!.phase).toBe("off");
  });
});
