// A person's colour in a meeting: their camera disc's rim lights in it while they talk, and their
// face in the meeting panel takes a ring of it. Picked from the person's id, so everyone sees the
// same colour for them. Brand colours and the UI's status green and amber; no pink. Pure.
//
// The brand purple is the meeting agent's own colour (spec meeting-agent-voice): the rim of
// whoever talks to it turns purple, so no person has it.

import { brand } from "../../shared/brand";

export const PERSON_COLOURS: readonly string[] = [brand.blue, "#16a34a", "#e2891c", "#0f9f9a", brand.yellow];

/** A small, stable hash of an id (FNV-1a, 32 bits). */
function hash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export const personColour = (id: string): string => PERSON_COLOURS[hash(id) % PERSON_COLOURS.length];
