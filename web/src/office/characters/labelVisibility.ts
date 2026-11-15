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
