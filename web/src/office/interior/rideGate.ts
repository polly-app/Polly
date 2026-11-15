// The ride gate: what `rideAdvance` is told about the destination. A floor held in the
// Floor_Cache already has all four ready parts, so the gate is simply Destination_Ready. Pure.

import { isDestinationReady, type ReadyParts } from "./destinationReady";

/** True when the doors may open on the destination. `floorCached` documents the fast path. */
export function rideReady(p: ReadyParts, floorCached: boolean): boolean {
  void floorCached; // a cached floor reports all four parts true, so it passes the same test
  return isDestinationReady(p);
}
