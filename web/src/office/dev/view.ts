// Named cameras for pictures. The Explorer keeps placing its follow camera every frame; a held
// view overwrites it after the Explorer's frame and before the draw, so nothing in the scene
// changes. `follow` lets go, and the Explorer's camera is back on the next frame.

import { playerPose } from "../explore/Explorer";
import { onOfficeFrame } from "./canvas";
import { goTo } from "./go";

type Vec = [number, number, number] | { x: number; y: number; z: number };
export type DevCamera = "follow" | `place:${string}` | { place: string } | { pos: Vec; target: Vec };
export type ViewResult = { camera: "follow" | "place" | "free"; pos?: [number, number, number]; target?: [number, number, number] };

let held: { off: () => void } | null = null;

const vec = (v: Vec, name: string): [number, number, number] => {
  const a = Array.isArray(v) ? v : [v?.x, v?.y, v?.z];
  if (a.length !== 3 || !a.every((n) => typeof n === "number" && Number.isFinite(n))) throw new Error(`${name} must be [x, y, z] or { x, y, z } in world metres.`);
  return a as [number, number, number];
};

function hold(pos: [number, number, number], target: [number, number, number]) {
  release();
  const off = onOfficeFrame((state) => {
    state.camera.position.set(...pos);
    state.camera.lookAt(...target);
  });
  held = { off };
}

function release() {
  held?.off();
  held = null;
}

export const viewHeld = (): boolean => held !== null;

/**
 * `follow`: the game's own camera. `{ place }` (or "place:<id>"): goes there with goTo, then looks
 * the way the player lands facing, from just in front of their head. `{ pos, target }`: a fixed
 * camera, world metres. Held until the next `view` call; `view("follow")` restores the follow camera.
 */
export async function view(camera: DevCamera): Promise<ViewResult> {
  if (camera === "follow") {
    release();
    return { camera: "follow" };
  }
  const place = typeof camera === "string" ? (camera.startsWith("place:") ? camera.slice(6) : null) : "place" in camera ? camera.place : null;
  if (place !== null) {
    release();
    await goTo(place);
    const fx = Math.sin(playerPose.yaw);
    const fz = Math.cos(playerPose.yaw);
    const pos: [number, number, number] = [playerPose.x + fx * 0.4, playerPose.y + 1.6, playerPose.z + fz * 0.4];
    const target: [number, number, number] = [pos[0] + fx * 10, pos[1] - 0.8, pos[2] + fz * 10];
    hold(pos, target);
    return { camera: "place", pos, target };
  }
  if (typeof camera === "object" && "pos" in camera) {
    const pos = vec(camera.pos, "pos");
    const target = vec(camera.target, "target");
    hold(pos, target);
    return { camera: "free", pos, target };
  }
  throw new Error('view takes "follow", "place:<id>", { place: id } or { pos, target }.');
}
