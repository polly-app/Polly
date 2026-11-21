// Shows a floor in the very frame it becomes the current one. A floor's visibility otherwise follows
// React (`shown` in Interior.tsx), which applies it a render after the store changed: a lift ride
// that swaps the floor and moves the player in the same frame would draw one frame with the new
// floor still hidden, so the camera looked out of the empty tower at the plaza (the flash after the
// doors closed). The ride calls `showFloorNow` right where it moves the player; React's own render
// then agrees with what is already on screen.

import type { Object3D } from "three";

const floors = new Map<Object3D, number>();

/** A floor's root group, by level, for as long as it is mounted. Returns the unregister. */
export function registerFloor(group: Object3D, level: number): () => void {
  floors.set(group, level);
  return () => void floors.delete(group);
}

/** Shows `level` and hides every other mounted floor, now. */
export function showFloorNow(level: number): void {
  for (const [group, l] of floors) group.visible = l === level;
}
