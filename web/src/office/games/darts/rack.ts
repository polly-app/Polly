// The darts on the board (spec game-room-play, C2): each thrown dart flies from the hand to where
// the room landed it, sticks with a short wobble (or drops off the cabinet to the floor), and the
// turn's darts are pulled out a moment after its last one. Pure state stepped by the layer; the
// layer turns `poses` into instance matrices.

import type { GameRoomLayout } from "../../interior/gameRoom";
import { boardToLocal, BOUNCE_S, DROP_S, drops, flightAt, FLIGHT_S, handPoint, PULL_AFTER, PULL_S, STICK_DEPTH, type V3 } from "./flight";

type Darts = GameRoomLayout["darts"];

export type Slot = { at: [number, number]; drop: boolean; t: number; pulled: number | null; from?: V3 };
export type DartPose = { p: V3; tail: V3; scale: number };

/** At most three darts in the board and three in the air. */
export const MAX_DARTS = 6;

const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export class DartRack {
  slots: Slot[] = [];
  /** Seconds until the darts in the board are pulled, or null. */
  pullIn: number | null = null;

  /** A dart thrown to `at`; `endsTurn`: the last of the turn (third, bust or win). */
  throwTo(at: [number, number], endsTurn: boolean, from?: V3): void {
    // Leftovers from a turn whose pull never ran go now.
    if (this.pullIn === null && this.slots.length >= 3) this.slots = [];
    this.slots.push({ at, drop: drops(at), t: 0, pulled: null, from });
    if (this.slots.length > MAX_DARTS) this.slots.splice(0, this.slots.length - MAX_DARTS);
    if (endsTurn) this.pullIn = FLIGHT_S + BOUNCE_S + PULL_AFTER;
  }

  /** The darts of the turn so far, already in the board (a reload or a late join). */
  settle(ats: readonly (readonly [number, number])[]): void {
    this.slots = ats.map((a) => ({ at: [a[0], a[1]], drop: drops(a), t: 10, pulled: null }));
    this.pullIn = null;
  }

  /** Something still moves. */
  get busy(): boolean {
    return this.pullIn !== null || this.slots.some((s) => s.t < FLIGHT_S + Math.max(BOUNCE_S, s.drop ? DROP_S : 0) || s.pulled !== null);
  }

  /** Advances the rack; returns whether it still moves. */
  step(dt: number): boolean {
    for (const s of this.slots) {
      s.t += dt;
      if (s.pulled !== null) s.pulled += dt;
    }
    if (this.pullIn !== null) {
      this.pullIn -= dt;
      if (this.pullIn <= 0) {
        this.pullIn = null;
        for (const s of this.slots) if (s.pulled === null) s.pulled = 0;
      }
    }
    this.slots = this.slots.filter((s) => s.pulled === null || s.pulled < PULL_S);
    return this.busy;
  }

  /** Where each dart is: its point, the way its tail points, and its size. */
  poses(d: Darts): DartPose[] {
    const face: V3 = [Math.sin(d.board.yaw), 0, Math.cos(d.board.yaw)];
    const hand = handPoint(d.oche);
    return this.slots.map((s) => {
      const target = boardToLocal(d.board, s.at, s.drop ? 0.02 : -STICK_DEPTH);
      let p: V3;
      let tail: V3;
      if (s.t < FLIGHT_S) {
        const f = flightAt(s.from ?? hand, target, s.t / FLIGHT_S);
        p = f.p;
        tail = [-f.dir[0], -f.dir[1], -f.dir[2]];
      } else if (s.drop) {
        // Off the cabinet: it bounces back a little and falls to the floor, lying on its side.
        const k = Math.min(1, (s.t - FLIGHT_S) / DROP_S);
        const e = k * k;
        p = [target[0] + face[0] * 0.18 * k, target[1] + (0.015 - target[1]) * e, target[2] + face[2] * 0.18 * k];
        tail = norm([face[0] * (1 - k) + 0.9 * k, 0.4 * (1 - k) + 0.04, face[2] * (1 - k) + 0.3 * k]);
      } else {
        // In the board, tail a touch up; a short wobble as it lands.
        const b = s.t - FLIGHT_S;
        const wob = b < BOUNCE_S ? Math.sin((b / BOUNCE_S) * Math.PI * 2) * (1 - b / BOUNCE_S) * 0.12 : 0;
        p = target;
        tail = norm([face[0], 0.14 + wob, face[2]]);
      }
      let scale = 1;
      if (s.pulled !== null) {
        const k = Math.min(1, s.pulled / PULL_S);
        p = [p[0] + face[0] * 0.14 * k, p[1] + 0.05 * k, p[2] + face[2] * 0.14 * k];
        scale = 1 - k;
      }
      return { p, tail, scale };
    });
  }
}
