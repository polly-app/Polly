import { describe, expect, it } from "vitest";
import { tt } from "../../../shared/net/games";
import { SEND_MS, shouldSendPose } from "../mouseInput";

describe("mouse paddle sends", () => {
  const still = tt.mouseToPose(0, 0.5, 0.5);
  it("sends the first pose, then at most 30 Hz", () => {
    expect(shouldSendPose(null, still, 0)).toBe(true);
    const moved = tt.mouseToPose(0, 0.6, 0.5, [0, 0, 2]);
    expect(shouldSendPose({ pose: still, at: 0 }, moved, SEND_MS - 1)).toBe(false);
    expect(shouldSendPose({ pose: still, at: 0 }, moved, SEND_MS)).toBe(true);
  });
  it("sends nothing while the paddle is still", () => {
    expect(shouldSendPose({ pose: still, at: 0 }, still, 10 * SEND_MS)).toBe(false);
    expect(shouldSendPose({ pose: still, at: 0 }, tt.mouseToPose(0, 0.5005, 0.5), 10 * SEND_MS)).toBe(false);
  });
});
