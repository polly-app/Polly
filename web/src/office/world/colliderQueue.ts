// Collider BVH builds off the hot path (Requirement 19).
//
// Colliders are queued when they are added. The queue drains:
// - all at once with `drainSync()`, for the Loading_State (nothing is on screen to stall);
// - otherwise in background tasks: MessageChannel tasks run outside requestAnimationFrame
//   callbacks, and each one builds colliders until 4 ms have passed, then yields;
// - meshes over 20,000 triangles go to a Worker running the same `build` (bvhBuild.ts) on a
//   transferred Float32Array; if Workers are unavailable or fail, they build in the background
//   tasks like the rest.
// Nothing ever builds inside a query: until its BVH exists a collider answers from its box
// (colliders.ts), and the query moves it to the front of the queue.
//
// Jobs can carry a group (a floor key) so callers can ask whether a group's colliders are built.

import { build, type Bvh } from "./bvhBuild";

export type ColliderJob = {
  /** World-space triangles, 9 floats each. Called once, when the job runs. */
  triangles: () => Float32Array;
  /** Receives the built BVH. */
  done: (bvh: Bvh) => void;
  group?: string;
};

type Entry = { job: ColliderJob; key: object; state: "queued" | "building" | "built" | "cancelled" };

const SLICE_MS = 4;
const WORKER_MIN_TRIANGLES = 20000;

const high: Entry[] = [];
const normal: Entry[] = [];
const byKey = new WeakMap<object, Entry>();
const groups = new Map<string, Set<Entry>>();
const waiters = new Map<string, (() => void)[]>();
let background = true;

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function settleGroup(group: string | undefined) {
  if (!group || !groupBuilt(group)) return;
  const list = waiters.get(group);
  waiters.delete(group);
  list?.forEach((w) => w());
}

function finish(e: Entry, bvh: Bvh) {
  if (e.state === "cancelled") return;
  e.state = "built";
  e.job.done(bvh);
  settleGroup(e.job.group);
}

function next(): Entry | undefined {
  return high.shift() ?? normal.shift();
}

// ---------------------------------------------------------------------------
// Worker (large meshes)

let worker: Worker | null | undefined;
let workerSeq = 0;
const inWorker = new Map<number, { e: Entry; tris: Float32Array | null }>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    if (typeof Worker === "undefined") throw new Error("no Worker");
    const w = new Worker(new URL("./bvhWorker.ts", import.meta.url), { type: "module" });
    w.onmessage = (ev: MessageEvent<{ id: number; bvh: Bvh }>) => {
      const job = inWorker.get(ev.data.id);
      inWorker.delete(ev.data.id);
      if (job) finish(job.e, ev.data.bvh);
    };
    w.onerror = () => {
      // Fall back to main-thread background builds, re-queueing anything in flight.
      worker = null;
      inWorker.forEach(({ e }) => {
        e.state = "queued";
        high.push(e);
      });
      inWorker.clear();
      schedule();
    };
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

function runOne(e: Entry, allowWorker: boolean) {
  if (e.state !== "queued") return;
  e.state = "building";
  const tris = e.job.triangles();
  const w = allowWorker && tris.length / 9 > WORKER_MIN_TRIANGLES ? getWorker() : null;
  if (w) {
    const id = ++workerSeq;
    inWorker.set(id, { e, tris: null });
    w.postMessage({ id, tris }, [tris.buffer]);
    return;
  }
  finish(e, build(tris));
}

// ---------------------------------------------------------------------------
// Background tasks

let channel: MessageChannel | null = null;
let scheduled = false;

function schedule() {
  if (!background || scheduled || (high.length === 0 && normal.length === 0)) return;
  scheduled = true;
  if (!channel && typeof MessageChannel !== "undefined") {
    channel = new MessageChannel();
    channel.port1.onmessage = slice;
    (channel.port1 as unknown as { unref?: () => void }).unref?.();
  }
  if (channel) channel.port2.postMessage(0);
  else setTimeout(slice, 0);
}

function slice() {
  scheduled = false;
  const t0 = now();
  let e: Entry | undefined;
  while (now() - t0 < SLICE_MS && (e = next())) runOne(e, true);
  schedule();
}

// ---------------------------------------------------------------------------
// API

/** Queues a build under `key` (the mesh). A key queued again replaces its previous job. */
export function enqueue(key: object, job: ColliderJob, priority: "high" | "normal" = "normal"): void {
  cancel(key);
  const e: Entry = { job, key, state: "queued" };
  byKey.set(key, e);
  (priority === "high" ? high : normal).push(e);
  if (job.group) {
    let set = groups.get(job.group);
    if (!set) groups.set(job.group, (set = new Set()));
    set.add(e);
  }
  schedule();
}

/** Moves a queued build to the front (a query reached it before it was built). */
export function prioritize(key: object): void {
  const e = byKey.get(key);
  if (!e || e.state !== "queued") return;
  const i = normal.indexOf(e);
  if (i >= 0) normal.splice(i, 1);
  const j = high.indexOf(e);
  if (j >= 0) high.splice(j, 1);
  high.unshift(e);
  schedule();
}

/** Drops a queued build (the collider was removed). */
export function cancel(key: object): void {
  const e = byKey.get(key);
  if (!e) return;
  byKey.delete(key);
  e.state = "cancelled";
  for (const q of [high, normal]) {
    const i = q.indexOf(e);
    if (i >= 0) q.splice(i, 1);
  }
  if (e.job.group) {
    groups.get(e.job.group)?.delete(e);
    settleGroup(e.job.group);
  }
}

/** Builds everything queued, now, on this thread. For the Loading_State only. */
export function drainSync(): void {
  let e: Entry | undefined;
  while ((e = next())) runOne(e, false);
}

/** Lets the queue drain in background tasks (on by default). */
export function startBackground(): void {
  background = true;
  schedule();
}

/** Stops background draining (builds then wait for `drainSync` or `startBackground`). */
export function pauseBackground(): void {
  background = false;
}

export function isBuilt(key: object): boolean {
  return byKey.get(key)?.state === "built";
}

/** Builds still queued or running. */
export function pendingBuilds(): number {
  return high.length + normal.length + inWorker.size;
}

/** True when every collider added with this group is built (or there are none). */
export function groupBuilt(group: string): boolean {
  const set = groups.get(group);
  if (!set) return true;
  for (const e of set) if (e.state !== "built") return false;
  return true;
}

/** Resolves once every collider of the group is built. */
export function whenGroupBuilt(group: string): Promise<void> {
  if (groupBuilt(group)) return Promise.resolve();
  return new Promise((resolve) => {
    const list = waiters.get(group) ?? [];
    list.push(resolve);
    waiters.set(group, list);
  });
}
