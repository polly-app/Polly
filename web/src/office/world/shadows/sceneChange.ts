// When the Static_Shadow_Map renders. A Scene_Change (Theme_Switch, static geometry added or
// removed, sun direction change, Interior_Active becoming false) sets a dirty flag; the next frame
// that is not inside the HQ renders the map once and clears it. Several changes before that frame
// coalesce into one render. While Interior_Active is true nothing renders (Requirement 8.5); the
// exit itself is a Scene_Change, so the map is fresh on the first frame outside.
//
// `stepStatic` is the pure rule (tested by property); the functions below hold the live flag that
// the Theme store, the cull registry and the ShadowSystem feed.

export type StaticShadowState = {
  /** A render is owed. Starts true: the map renders once when the scene first draws. */
  dirty: boolean;
  /** Interior_Active on the previous frame, to detect the exit. */
  wasInterior: boolean;
};

export type FrameEvents = {
  /** At least one Scene_Change was reported since the previous frame. */
  changed: boolean;
  /** Interior_Active on this frame. */
  interior: boolean;
};

export const initialStaticState = (): StaticShadowState => ({ dirty: true, wasInterior: false });

/** One frame: whether to render the static map now, and the next state. */
export function stepStatic(s: StaticShadowState, ev: FrameEvents): { state: StaticShadowState; render: boolean } {
  const exited = s.wasInterior && !ev.interior;
  const dirty = s.dirty || ev.changed || exited;
  if (ev.interior || !dirty) return { state: { dirty, wasInterior: ev.interior }, render: false };
  return { state: { dirty: false, wasInterior: false }, render: true };
}

// ---------------------------------------------------------------------------
// Live flag

let pending = false;
let generation = 0;

/** Reports a Scene_Change: the static map re-renders on the next frame outside the HQ. */
export function markSceneChange(): void {
  pending = true;
  generation++;
}

/** Returns whether a change was reported since the last call, and clears it. */
export function consumeSceneChange(): boolean {
  const was = pending;
  pending = false;
  return was;
}

/** Increases on every reported change (for things that cache against the static map). */
export const sceneGeneration = () => generation;
