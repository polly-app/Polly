// Character label visibility and fade (Requirement 10). Pure: no React or three.js.
//
// A label is wanted within the Label_Distance while its character is on screen. Its alpha moves
// linearly toward 1 (shown) or 0 (hidden) over `fadeS` seconds. A hidden label at alpha 0 is a
// fixed point: `stepLabel` returns the same state object, so the layer knows to write nothing.

export const LABEL_DISTANCE = 30;
export const LABEL_FADE_S = 0.2;

export type LabelState = { shown: boolean; alpha: number };

export const HIDDEN: LabelState = Object.freeze({ shown: false, alpha: 0 });

export function wantLabel(distance: number, inFrustum: boolean, labelDistance = LABEL_DISTANCE): boolean {
  return inFrustum && distance <= labelDistance;
}

/** One frame of `dt` seconds. Returns `s` itself when nothing changes. */
export function stepLabel(s: LabelState, wantShown: boolean, dt: number, fadeS = LABEL_FADE_S): LabelState {
  const target = wantShown ? 1 : 0;
  if (s.alpha === target && s.shown === wantShown) return s;
  const step = fadeS > 0 ? Math.max(dt, 0) / fadeS : 1;
  const alpha = wantShown ? Math.min(1, s.alpha + step) : Math.max(0, s.alpha - step);
  return { shown: wantShown, alpha };
}

/** Seconds a name tag's blocked state (behind a wall or the player, or crowded out by another
 * tag) must hold before the tag hides or shows, so a head bobbing at an edge does not flicker. */
export const TAG_HOLD_S = 0.3;

export type Hold = { on: boolean; held: number };

/** One frame of a held flag: `on` follows `raw` only after `raw` has differed for `hold` seconds. */
export function stepHold(h: Hold, raw: boolean, dt: number, hold = TAG_HOLD_S): Hold {
  if (raw === h.on) return h.held === 0 ? h : { on: h.on, held: 0 };
  const held = h.held + Math.max(dt, 0);
  return held >= hold ? { on: raw, held: 0 } : { on: h.on, held };
}

/** A name tag to place on screen: centre, size in pixels, and whether it sits lifted now. */
export type TagBox = { x: number; y: number; w: number; h: number; lifted: boolean };
/** Where it went (`lifted`: one tag-height up), whether no spot was free, and whether its own spot
 * over the head is taken (the layer lifts or lowers it once that has held a moment). */
export type TagPlace = { y: number; lifted: boolean; crowded: boolean; wantLift: boolean };

/**
 * Places tags in the order given (tags already on screen first, then nearest first). Each keeps
 * the spot it has (over the head, or lifted one tag-height) while that is free, and takes the other
 * one only when its own is taken; with both taken it is crowded out.
 */
export function placeTags(tags: readonly TagBox[], gap = 4): TagPlace[] {
  const placed: [number, number, number, number][] = [];
  const free = (x: number, y: number, w: number, h: number) =>
    !placed.some(([a0, b0, a1, b1]) => x - w / 2 < a1 + gap && x + w / 2 + gap > a0 && y - h / 2 < b1 + gap && y + h / 2 + gap > b0);
  return tags.map((t) => {
    const up = t.y - t.h - gap;
    const wantLift = !free(t.x, t.y, t.w, t.h);
    const tries: [number, boolean][] = t.lifted ? [[up, true], [t.y, false]] : [[t.y, false], [up, true]];
    for (const [y, lifted] of tries) {
      if (free(t.x, y, t.w, t.h)) {
        placed.push([t.x - t.w / 2, y - t.h / 2, t.x + t.w / 2, y + t.h / 2]);
        return { y, lifted, crowded: false, wantLift };
      }
    }
    return { y: t.y, lifted: t.lifted, crowded: true, wantLift };
  });
}
