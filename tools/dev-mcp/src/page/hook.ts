// Typed calls to the page hook, `window.__polly` (web/src/office/dev/install.ts). The tools use
// only this hook (requirement 10.5); nothing here reaches into a store.

import type { Page } from "playwright-core";
import { DevError } from "../run.ts";

/** A place id ("spawn", "plaza", "floor:28", "entrance:hq", "tower:<plot>:<level>") or an agent. */
export type GoPlace = string | { agent: string };
export type Vec3 = [number, number, number] | { x: number; y: number; z: number };
/** The hook's named cameras (dev/view.ts). */
export type DevCamera = "follow" | `place:${string}` | { place: string } | { pos: Vec3; target: Vec3 };
export type Arrived = { place: string; level: number | null; x: number; z: number };
export type ViewResult = { camera: "follow" | "place" | "free"; pos?: [number, number, number]; target?: [number, number, number] };
export type Settled = { waitedMs: number; frames: number; cameraStill: boolean };
export type PlayerState = { pos: [number, number, number]; yaw: number; mode: string; indoors: boolean; floor: number | null; seated: boolean; locked: boolean; speed: number } & Record<string, unknown>;

/** Debug views for pictures (web/src/office/dev/debugViews.ts). */
export const DEBUG_MODES = ["wireframe", "collision", "overdraw", "lightmap", "ao", "normals", "none"] as const;
export type DebugMode = (typeof DEBUG_MODES)[number];
export type DebugResult = { mode: DebugMode; note: string; changed: number };
export type FreezeResult = { frozen: boolean; time: number; notFrozen?: string[] };
export type SceneQuery = { name?: string; near?: { x: number; y?: number; z: number; radius: number }; type?: string; limit?: number; shownOnly?: boolean };
export type PickAt = ({ x: number; y: number } | { ndc: [number, number] }) & { limit?: number; all?: boolean };
/** perf.top's per-object totals (web/src/office/dev/drawTop.ts DrawRecord). */
export type DrawCounts = { main: number; shadow: number; other: number };
export type DrawRecord = {
  id: number;
  name: string;
  type: string;
  path: string;
  parent: string;
  materials: string[];
  geometry: string;
  instances: number;
  visible: boolean;
  frustumCulled: boolean;
  inFrustum: boolean | null;
  pos: [number, number, number];
  building: string;
  floor: number | null;
  calls: DrawCounts;
  tris: DrawCounts;
};
export type DrawTop = { frames: number; seconds: number; totals: { calls: DrawCounts; tris: DrawCounts }; objects: DrawRecord[]; dropped: number; leftWrapped: boolean };

type Hook = {
  version: number;
  ready: boolean;
  whenReady(timeoutMs?: number): Promise<true>;
  state(area?: string): unknown;
  areas(): string[];
  goTo(place: GoPlace): Promise<Arrived>;
  view(camera: DevCamera): Promise<ViewResult>;
  settle(opts?: { frames?: number; timeoutMs?: number; stillMs?: number }): Promise<Settled>;
  perf: { sample(seconds?: number): Promise<unknown>; benchmark(): Promise<unknown>; top?(opts: { seconds?: number; frames?: number; max?: number }): Promise<DrawTop> };
  // Version 2 and up.
  scene?: { query(q: SceneQuery): unknown; pick(at: PickAt): unknown };
  debug?(mode: DebugMode): Promise<DebugResult>;
  freeze?(opts?: { time?: number }): FreezeResult;
  unfreeze?(): FreezeResult;
};
type HookWindow = { __polly?: Hook };

/** The words of a failed page.evaluate: the page's own message, without Playwright's prefix or stack. */
export function hookWords(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  const first = raw.split("\n").find((l) => l.trim() && !/^\s*at /.test(l)) ?? raw;
  return first.replace(/^\w+\.\w+:\s*/, "").replace(/^(Error|TypeError|RangeError):\s*/, "").trim() || "the page call failed";
}

async function call<T>(page: Page, what: string, fn: (h: Hook, arg: never) => T | Promise<T>, arg?: unknown): Promise<T> {
  try {
    // The hook is checked in the page, so a missing one says so instead of "cannot read undefined".
    return (await page.evaluate(
      // eslint-disable-next-line no-new-func
      new Function("arg", `const h = window.__polly; if (!h) throw new Error("NO_HOOK"); return (${fn.toString()})(h, arg);`) as (arg: unknown) => T,
      arg,
    )) as T;
  } catch (e) {
    const words = hookWords(e);
    if (words.includes("NO_HOOK")) throw new DevError(`${what}: the page has no window.__polly (it loads only with ?dev on the dev server).`);
    throw new DevError(`${what}: ${words}`);
  }
}

/** Waits until `window.__polly` exists on the page. */
export async function waitForHook(page: Page, timeoutMs: number): Promise<void> {
  try {
    await page.waitForFunction(() => (window as unknown as HookWindow).__polly !== undefined, undefined, { timeout: timeoutMs });
  } catch {
    throw new DevError(`No window.__polly after ${Math.round(timeoutMs / 1000)} s: the hook loads only with ?dev on a dev server build (or VITE_POLLY_DEV_HOOK=1). Check logs for page errors.`);
  }
}

export const whenReady = (page: Page, timeoutMs: number) => call(page, "whenReady", (h, t: number) => h.whenReady(t), timeoutMs);
export const isReady = (page: Page) => call(page, "ready", (h) => h.ready);
export const readState = (page: Page, area?: string) => call(page, area ? `state(${area})` : "state", (h, a: string | undefined) => h.state(a), area);
export const areas = (page: Page) => call(page, "areas", (h) => h.areas());
export const goTo = (page: Page, place: GoPlace) => call(page, "goTo", (h, p: GoPlace) => h.goTo(p), place);
export const view = (page: Page, camera: DevCamera) => call(page, "view", (h, c: DevCamera) => h.view(c), camera);
export type SettleOptions = { frames?: number; timeoutMs?: number; stillMs?: number };
export const settle = (page: Page, opts: SettleOptions = {}) => call(page, "settle", (h, o: SettleOptions) => h.settle(o), opts);
export const perfSample = (page: Page, seconds?: number) => call(page, "perf.sample", (h, s: number | undefined) => h.perf.sample(s), seconds);
export const perfBenchmark = (page: Page) => call(page, "perf.benchmark", (h) => h.perf.benchmark());
export const player = (page: Page) => readState(page, "player") as Promise<PlayerState>;

// Version 2 members. A page from before them (an old tab, a stale build) has no such member: the
// call says to reload instead of "not a function".
const OLD = "the page's hook is older than polly-dev (version 1): reload the page (page_close, page_open) so Vite serves the new dev hook";

export const perfTop = (page: Page, opts: { seconds?: number; frames?: number; max?: number }) =>
  call(page, "perf.top", (h, o: { seconds?: number; frames?: number; max?: number }) => {
    if (!h.perf.top) throw new Error("OLD_HOOK");
    return h.perf.top(o);
  }, opts).catch(old) as Promise<DrawTop>;
export const sceneQuery = (page: Page, q: SceneQuery) =>
  call(page, "scene.query", (h, a: SceneQuery) => {
    if (!h.scene) throw new Error("OLD_HOOK");
    return h.scene.query(a);
  }, q).catch(old);
export const pick = (page: Page, at: PickAt) =>
  call(page, "scene.pick", (h, a: PickAt) => {
    if (!h.scene) throw new Error("OLD_HOOK");
    return h.scene.pick(a);
  }, at).catch(old);
export const debugView = (page: Page, mode: DebugMode) =>
  call(page, "debug", (h, m: DebugMode) => {
    if (!h.debug) throw new Error("OLD_HOOK");
    return h.debug(m);
  }, mode).catch(old) as Promise<DebugResult>;
export const freeze = (page: Page, opts: { time?: number } = {}) =>
  call(page, "freeze", (h, o: { time?: number }) => {
    if (!h.freeze) throw new Error("OLD_HOOK");
    return h.freeze(o);
  }, opts).catch(old) as Promise<FreezeResult>;
export const unfreeze = (page: Page) =>
  call(page, "unfreeze", (h) => {
    if (!h.unfreeze) throw new Error("OLD_HOOK");
    return h.unfreeze();
  }).catch(old) as Promise<FreezeResult>;

function old(e: unknown): never {
  if (e instanceof Error && e.message.includes("OLD_HOOK")) throw new DevError(`${e.message.split(":")[0]}: ${OLD}.`);
  throw e;
}
