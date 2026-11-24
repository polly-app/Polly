// The darts aim on this page (spec game-room-play, C2): my mouse aim (the pointer's ray onto the
// board), sent to the room at most every `AIM_EVERY_MS`, and a small bridge so the HUD (outside
// the canvas) can cast rays with the world's camera. Live crosses are drawn by the layer from
// `onAimLocal` listeners, never through React state.

import { type Camera, Vector2, Vector3, Raycaster } from "three";
import { AIM_EVERY_MS } from "../../../shared/net";
import { clampAim } from "../../../shared/net/games/darts/rules";
import { floorY } from "../../interior/dimensions";
import { frameLot, worldToLocal } from "../../interior/hqFrame";
import { GAME_FLOOR, room } from "../stations";
import { rayToBoard } from "./flight";

/** Sends the latest of a stream of aims at most once every `every` ms, the last one always. */
export class AimThrottle {
  private last = -Infinity;
  private pending: [number, number] | null = null;
  private timer: unknown = null;

  constructor(
    private readonly send: (v: [number, number]) => void,
    private readonly every = AIM_EVERY_MS,
    private readonly now: () => number = () => performance.now(),
    private readonly later: (fn: () => void, ms: number) => unknown = (fn, ms) => setTimeout(fn, ms),
    private readonly cancel: (t: unknown) => void = (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  ) {}

  push(v: [number, number]): void {
    const t = this.now();
    if (t - this.last >= this.every && this.timer === null) {
      this.last = t;
      this.send(v);
      return;
    }
    this.pending = v;
    if (this.timer === null) this.timer = this.later(() => this.flush(), Math.max(0, this.last + this.every - t));
  }

  private flush(): void {
    this.timer = null;
    if (!this.pending) return;
    const v = this.pending;
    this.pending = null;
    this.last = this.now();
    this.send(v);
  }

  stop(): void {
    if (this.timer !== null) this.cancel(this.timer);
    this.timer = null;
    this.pending = null;
  }
}

/** The world's camera and canvas, set by the layer so the HUD can aim. */
export const view3d: { camera: Camera | null; canvas: HTMLCanvasElement | null } = { camera: null, canvas: null };

/** My mouse aim (board coords), or null before the pointer met the board. */
let mine: [number, number] | null = null;
const listeners = new Set<(v: [number, number] | null) => void>();
export const myAim = (): [number, number] | null => mine;
export function setMyAim(v: [number, number] | null): void {
  mine = v;
  listeners.forEach((l) => l(v));
}
/** My mouse aim as it moves. Returns the unsubscribe. */
export function onAimLocal(l: (v: [number, number] | null) => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

const ray = new Raycaster();
const ndc = new Vector2();
const far = new Vector3();

/** The board point under a client (screen) point, clamped to the aim limit; null when it misses. */
export function pointerToBoard(clientX: number, clientY: number): [number, number] | null {
  const { camera, canvas } = view3d;
  if (!camera || !canvas) return null;
  const r = canvas.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return null;
  ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const base = floorY(GAME_FLOOR, frameLot().baseY);
  const o = ray.ray.origin;
  far.copy(o).addScaledVector(ray.ray.direction, 10);
  const [ox, oz] = worldToLocal(o.x, o.z);
  const [fx, fz] = worldToLocal(far.x, far.z);
  const d: [number, number, number] = [(fx - ox) / 10, (far.y - o.y) / 10, (fz - oz) / 10];
  const at = rayToBoard(room().darts.board, [ox, o.y - base, oz], d);
  return at ? [clampAim(at[0]), clampAim(at[1])] : null;
}
