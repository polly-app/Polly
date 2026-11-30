// The dev page hook, `window.__polly`: one stable surface for the dev tools (tools/dev-mcp), so
// they never reach into a store directly. Loaded by `import()` from main.tsx only when
// enabled.ts says so; a normal build carries none of this in its main chunk.

import { devAreaNames } from "./areas";
import { type DebugMode, debugView } from "./debugViews";
import { drawTop } from "./drawTop";
import { freeze, unfreeze } from "./freeze";
import { type GoPlace, goTo } from "./go";
import "./people"; // registers the `people` area (agents and peers, in world metres)
import { benchmark, sample } from "./perfBridge";
import { readAllAreas, readArea } from "./plain";
import { isReady, whenReady } from "./ready";
import { type PickAt, pick, type SceneQuery, sceneQuery } from "./sceneInfo";
import { settle } from "./settle";
import { type DevCamera, view } from "./view";

// 2: perf.top, scene.query and scene.pick, debug views, freeze and unfreeze.
export const POLLY_HOOK_VERSION = 2;

const hook = {
  version: POLLY_HOOK_VERSION,
  /** True once the world is mounted and the title screen is done. */
  get ready(): boolean {
    return isReady();
  },
  whenReady,
  /** One area as plain JSON, or every area by name. */
  state: (area?: string) => (area === undefined ? readAllAreas() : readArea(area)),
  areas: devAreaNames,
  goTo: (place: GoPlace) => goTo(place),
  view: (camera: DevCamera) => view(camera),
  settle,
  perf: { sample, benchmark, top: drawTop },
  scene: { query: (q: SceneQuery) => sceneQuery(q), pick: (at: PickAt) => pick(at) },
  /** A debug view for pictures (debugViews.ts); "none" undoes it. */
  debug: (mode: DebugMode) => debugView(mode),
  /** Holds the office clock still (freeze.ts); `time` fixes clock.elapsedTime. */
  freeze,
  /** Lets the clock run again from where it stopped. */
  unfreeze,
};

export type PollyHook = typeof hook;

(window as unknown as { __polly?: PollyHook }).__polly = hook;
