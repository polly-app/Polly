// The Amenity setting: whether the Amenity floor (level 26) is listed in the tablet. Pure: no
// React, Three.js or DOM imports. The stored value is the raw string "on" or "off".

import { AMENITY_LEVEL } from "./specialFloors";

export const AMENITY_KEY = "polly.interior.amenity.v1";

/** `"on"` is true, `"off"` is false, anything else is null (the caller falls back to on). */
export function parseAmenity(raw: unknown): boolean | null {
  return raw === "on" ? true : raw === "off" ? false : null;
}

export const serializeAmenity = (on: boolean): "on" | "off" => (on ? "on" : "off");

/** The floor stays listed while the player is on it, even with the setting off. */
export const amenityListed = (setting: boolean, currentLevel: number): boolean => setting || currentLevel === AMENITY_LEVEL;
