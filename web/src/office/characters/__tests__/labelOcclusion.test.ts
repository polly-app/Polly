// Name tags hide behind the player's own body.
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { behindPlayer, playerBody } from "../labelOcclusion";

describe("behindPlayer", () => {
  afterEach(() => Object.assign(playerBody, { x: 0, y: 0, z: 0, on: false }));

  it("hides what the body stands in front of, from a follow camera behind it", () => {
    Object.assign(playerBody, { x: 0, y: 0, z: 0, on: true });
    const camera = new Vector3(0, 2.1, -4.4);
    // An agent's head and tag straight ahead, beyond the player: through the player's head.
    expect(behindPlayer(camera, new Vector3(0, 1.6, 5))).toBe(true);
    expect(behindPlayer(camera, new Vector3(0, 2.0, 5))).toBe(true);
    // Off to the side, or well above the body: in view.
    expect(behindPlayer(camera, new Vector3(3, 1.6, 5))).toBe(false);
    expect(behindPlayer(camera, new Vector3(0, 6, 5))).toBe(false);
    // In front of the player (between the camera and the body): in view.
    expect(behindPlayer(camera, new Vector3(0, 1.6, -2))).toBe(false);
  });

  it("hides nothing before the player has a body", () => {
    expect(behindPlayer(new Vector3(0, 2, -4), new Vector3(0, 1.6, 5))).toBe(false);
  });
});
