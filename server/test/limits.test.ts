import { describe, expect, it } from "vitest";
import { HOST_FRAME_MAX } from "@polly/net";
import { admit, BURST, createLimiter } from "../src/limits";

describe("limits", () => {
  it("lets a burst through, then drops, then refills", () => {
    const l = createLimiter(0);
    const verdicts = Array.from({ length: BURST + 5 }, () => admit(l, 100, 0));
    expect(verdicts.filter((v) => v === "ok")).toHaveLength(BURST);
    expect(verdicts.slice(BURST).every((v) => v === "drop")).toBe(true);
    expect(admit(l, 100, 500)).toBe("ok"); // 10 tokens back after half a second
  });

  it("allows a steady 10 per second forever", () => {
    const l = createLimiter(0);
    for (let t = 0; t < 60_000; t += 100) expect(admit(l, 120, t)).toBe("ok");
  });

  it("closes after two seconds over the hard cap", () => {
    const l = createLimiter(0);
    let closed = -1;
    for (let i = 0; i < 400 && closed < 0; i++) {
      const t = i * 10; // 100 per second
      if (admit(l, 50, t) === "close-fast") closed = t;
    }
    expect(closed).toBeGreaterThanOrEqual(1000);
    expect(closed).toBeLessThan(2000);
  });

  it("closes on the third oversize message within a minute", () => {
    const l = createLimiter(0);
    expect(admit(l, 5000, 0)).toBe("drop");
    expect(admit(l, 5000, 61_000)).toBe("drop"); // the first one has aged out
    expect(admit(l, 5000, 62_000)).toBe("drop");
    expect(admit(l, 5000, 63_000)).toBe("close-big");
  });

  it("lets a meeting's host send its agent's boards (the room passes a bigger cap)", () => {
    const l = createLimiter(0);
    expect(admit(l, 200 * 1024, 0, HOST_FRAME_MAX)).toBe("ok");
    expect(admit(l, 300 * 1024, 10, HOST_FRAME_MAX)).toBe("drop");
    expect(admit(l, 4096, 20)).toBe("drop"); // everyone else keeps the normal cap
  });
});
