// What an agent does on its floor, frame by frame. Pure: no React, Three.js or DOM imports, so it
// runs in tests. One `AgentBrain` per agent on the mounted floor.
//
// A busy agent works at its desk: it walks there if it is elsewhere, sits down and stays. An idle
// agent gets up and spends its time around the floor: on a sofa or an armchair, at a meeting
// table, at the kitchen counter, looking over a colleague's shoulder, or back at its own desk for
// a while. It walks real paths (see nav.ts), eases into and out of seats, and never takes a seat
// someone else has claimed.

import { findPath, type Point } from "./nav";
import type { Desk, FloorLayout, Spot } from "./types";

export type AgentClip = "idle" | "talk" | "walk" | "phone" | "sit" | "wave";
/** A clip held while standing by the desk (see `setStance`). */
export type StanceClip = "idle" | "talk" | "wave" | "phone";

/** Where the body is: HQ-local (x, z), the way it faces, and how far above the floor it sits. */
export type Pose = { x: number; z: number; yaw: number; y: number };

/** Walking speed: the walk clip covers about 0.98 m per second, so the feet do not slide. */
export const AGENT_WALK_SPEED = 0.98;
const TURN_RATE = 5.5; // radians per second
const SIT_TIME = 0.7;
const DESK_SEAT_Y = 0.47;

type Target =
  | { kind: "desk" }
  | { kind: "spot"; spot: Spot; key: string }
  /** Standing at a point (by a colleague's desk), facing `yaw`. */
  | { kind: "stand"; x: number; z: number; yaw: number; clip: AgentClip };

type Phase =
  | { kind: "rest"; target: Target; until: number }
  | { kind: "rise"; t: number; from: Pose; to: Pose }
  | { kind: "walk"; path: Point[]; i: number; target: Target }
  | { kind: "settle"; t: number; from: Pose; to: Pose; target: Target };

/** What a brain needs from the floor around it. */
export type FloorContext = {
  layout: FloorLayout;
  /** Claims a seat or spot by key; false when someone else holds it. */
  claim(key: string, who: string): boolean;
  release(key: string, who: string): void;
};

const wrap = (a: number) => {
  let x = (a + Math.PI) % (Math.PI * 2);
  if (x < 0) x += Math.PI * 2;
  return x - Math.PI;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
const spotKey = (s: Spot) => `${s.x.toFixed(2)},${s.z.toFixed(2)}`;
const lerpPose = (a: Pose, b: Pose, t: number): Pose => ({
  x: a.x + (b.x - a.x) * t,
  z: a.z + (b.z - a.z) * t,
  yaw: a.yaw + wrap(b.yaw - a.yaw) * t,
  y: a.y + (b.y - a.y) * t,
});

export class AgentBrain {
  pose: Pose;
  clip: AgentClip = "idle";
  private phase: Phase;
  private time = 0;
  private holding: string | null = null;

  constructor(
    readonly id: string,
    private readonly ctx: FloorContext,
    private readonly desk: Desk | null,
    private busy: boolean,
    private readonly rng: () => number,
    private stance: StanceClip | null = null,
  ) {
    // Start somewhere sensible without walking: busy at the desk, idle somewhere around the floor.
    const target = this.dutyTarget() ?? this.pickIdleTarget(true);
    this.pose = this.restPose(target);
    this.phase = { kind: "rest", target, until: this.restLength(target) * (0.2 + this.rng() * 0.8) };
    this.clip = this.restClip(target);
  }

  /** The agent's status changed: a busy agent heads for its desk soon, an idle one gets up soon. */
  setBusy(busy: boolean): void {
    if (busy === this.busy) return;
    this.busy = busy;
    if (this.phase.kind === "rest") this.phase.until = Math.min(this.phase.until, this.time + 0.5 + this.rng() * 2.5);
    if (this.phase.kind === "walk" && busy && this.phase.target.kind !== "desk") this.goTo({ kind: "desk" });
  }

  /**
   * Stands the agent beside its desk, facing the room, holding `clip` (waving for the user, on
   * the phone) until the stance is cleared with null. It walks there first if it is elsewhere.
   * An agent without a desk ignores it.
   */
  setStance(clip: StanceClip | null): void {
    if (clip === this.stance) return;
    const was = this.stance;
    this.stance = clip;
    const p = this.phase;
    // Already standing by the desk: only the clip changes.
    if (was && clip && (p.kind === "rest" || p.kind === "settle") && p.target.kind === "stand") {
      p.target.clip = clip;
      if (p.kind === "rest") this.clip = clip;
      return;
    }
    if (p.kind === "rest") p.until = Math.min(p.until, this.time + 0.2 + this.rng() * 0.6);
    if (p.kind === "walk") {
      const duty = this.dutyTarget();
      if (duty) this.goTo(duty);
    }
  }

  /** Advances the agent by `dt` seconds. */
  update(dt: number): void {
    this.time += dt;
    const p = this.phase;
    switch (p.kind) {
      case "rest": {
        if (this.time < p.until) return;
        const seated = this.isSeat(p.target);
        if (seated) {
          const from = { ...this.pose };
          const [ax, az] = this.approachOf(p.target);
          this.phase = { kind: "rise", t: 0, from, to: { x: ax, z: az, yaw: this.pose.yaw, y: 0 } };
          this.clip = "idle";
        } else this.leave();
        return;
      }
      case "rise": {
        p.t = Math.min(p.t + dt / SIT_TIME, 1);
        this.pose = lerpPose(p.from, p.to, smooth(p.t));
        if (p.t >= 1) this.leave();
        return;
      }
      case "walk": {
        this.clip = "walk";
        let step = AGENT_WALK_SPEED * dt;
        while (step > 0 && p.i < p.path.length) {
          const [tx, tz] = p.path[p.i];
          const dx = tx - this.pose.x;
          const dz = tz - this.pose.z;
          const d = Math.hypot(dx, dz);
          if (d > 1e-4) {
            const want = Math.atan2(dx, dz);
            const diff = wrap(want - this.pose.yaw);
            this.pose.yaw = wrap(this.pose.yaw + Math.sign(diff) * Math.min(Math.abs(diff), TURN_RATE * dt));
          }
          if (d <= step) {
            this.pose.x = tx;
            this.pose.z = tz;
            step -= d;
            p.i += 1;
          } else {
            this.pose.x += (dx / d) * step;
            this.pose.z += (dz / d) * step;
            step = 0;
          }
        }
        if (p.i >= p.path.length) {
          this.phase = { kind: "settle", t: 0, from: { ...this.pose }, to: this.restPose(p.target), target: p.target };
          this.clip = "idle";
        }
        return;
      }
      case "settle": {
        p.t = Math.min(p.t + dt / SIT_TIME, 1);
        this.pose = lerpPose(p.from, p.to, smooth(p.t));
        if (this.isSeat(p.target) && p.t > 0.35) this.clip = "sit";
        if (p.t >= 1) {
          this.phase = { kind: "rest", target: p.target, until: this.time + this.restLength(p.target) };
          this.clip = this.restClip(p.target);
        }
        return;
      }
    }
  }

  /** Lets go of any claimed seat (the floor is being unmounted). */
  dispose(): void {
    if (this.holding) this.ctx.release(this.holding, this.id);
    this.holding = null;
  }

  // --- Decisions ----------------------------------------------------------------------------

  private leave(): void {
    if (this.holding) this.ctx.release(this.holding, this.id);
    this.holding = null;
    this.goTo(this.dutyTarget() ?? this.pickIdleTarget(false));
  }

  /** Where the agent must be: standing by its desk (a stance), seated at it (busy), or null. */
  private dutyTarget(): Target | null {
    if (!this.desk) return null;
    if (this.stance) {
      // Beside the chair, back to the desk, so the wave faces the room.
      const [x, z] = this.desk.approach;
      return { kind: "stand", x, z, yaw: this.desk.facing + Math.PI, clip: this.stance };
    }
    return this.busy ? { kind: "desk" } : null;
  }

  private goTo(target: Target): void {
    const [tx, tz] = this.approachOf(target);
    const path = findPath(this.ctx.layout, [this.pose.x, this.pose.z], [tx, tz]);
    if (!path) {
      // Nowhere to go from here: stand a moment and think again.
      this.release(target);
      this.phase = { kind: "rest", target: { kind: "stand", x: this.pose.x, z: this.pose.z, yaw: this.pose.yaw, clip: "idle" }, until: this.time + 2 };
      this.clip = "idle";
      return;
    }
    this.phase = { kind: "walk", path, i: 1, target };
  }

  private pickIdleTarget(initial: boolean): Target {
    const { layout } = this.ctx;
    const spots = layout.spots ?? [];
    const r = this.rng();
    // A seat or a spot somewhere on the floor.
    if (spots.length && r < 0.6) {
      for (let tries = 0; tries < 6; tries++) {
        const spot = spots[Math.floor(this.rng() * spots.length)];
        const key = spotKey(spot);
        if (this.claim(key)) return { kind: "spot", spot, key };
      }
    }
    // Looking over a colleague's shoulder.
    const others = layout.desks.filter((d) => d.id !== this.desk?.id);
    if (others.length && r < 0.82) {
      const d = others[Math.floor(this.rng() * others.length)];
      const yaw = Math.atan2(d.seat[0] - d.approach[0], d.seat[1] - d.approach[1]);
      const key = `visit:${d.id}`;
      if (this.claim(key)) return { kind: "spot", key, spot: { x: d.approach[0], z: d.approach[1], yaw, pose: "stand", cell: d.cell, approach: d.approach } };
    }
    if (this.desk) return { kind: "desk" };
    // No desk and nothing free: stand where we are (only ever at the very start).
    return { kind: "stand", x: this.pose?.x ?? layout.liftLobby.x0, z: this.pose?.z ?? layout.liftLobby.z1, yaw: 0, clip: initial ? "idle" : "phone" };
  }

  private claim(key: string): boolean {
    if (this.holding === key) return true;
    if (!this.ctx.claim(key, this.id)) return false;
    if (this.holding) this.ctx.release(this.holding, this.id);
    this.holding = key;
    return true;
  }

  private release(target: Target): void {
    if (target.kind === "spot" && this.holding === target.key) {
      this.ctx.release(target.key, this.id);
      this.holding = null;
    }
  }

  // --- Geometry and timing ------------------------------------------------------------------

  private isSeat(t: Target): boolean {
    return t.kind === "desk" || (t.kind === "spot" && t.spot.pose === "sit");
  }

  private approachOf(t: Target): Point {
    if (t.kind === "desk") return this.desk ? [this.desk.approach[0], this.desk.approach[1]] : [this.pose.x, this.pose.z];
    if (t.kind === "spot") return [t.spot.approach[0], t.spot.approach[1]];
    return [t.x, t.z];
  }

  private restPose(t: Target): Pose {
    if (t.kind === "desk" && this.desk) return { x: this.desk.seat[0], z: this.desk.seat[1], yaw: this.desk.facing, y: DESK_SEAT_Y };
    if (t.kind === "spot") return { x: t.spot.x, z: t.spot.z, yaw: t.spot.yaw, y: t.spot.pose === "sit" ? (t.spot.seatY ?? DESK_SEAT_Y) : 0 };
    if (t.kind === "stand") return { x: t.x, z: t.z, yaw: t.yaw, y: 0 };
    return { x: this.pose.x, z: this.pose.z, yaw: this.pose.yaw, y: 0 };
  }

  private restClip(t: Target): AgentClip {
    if (this.isSeat(t)) return "sit";
    if (t.kind === "stand") return t.clip;
    // Standing spots: chatting by a colleague's desk, or at the kitchen counter.
    if (t.kind === "spot" && t.key.startsWith("visit:")) return "talk";
    const r = this.rng();
    return r < 0.4 ? "idle" : r < 0.7 ? "talk" : "phone";
  }

  private restLength(t: Target): number {
    if (t.kind === "desk" && this.busy) return Infinity;
    // Holding a stance by the desk lasts until the stance is cleared.
    if (t.kind === "stand" && this.stance && t.clip === this.stance) return Infinity;
    if (t.kind === "desk") return 10 + this.rng() * 15;
    return 8 + this.rng() * 16;
  }
}

/** A floor's shared claims on seats and spots. */
export function createClaims(): Pick<FloorContext, "claim" | "release"> {
  const held = new Map<string, string>();
  return {
    claim(key, who) {
      const owner = held.get(key);
      if (owner && owner !== who) return false;
      held.set(key, who);
      return true;
    },
    release(key, who) {
      if (held.get(key) === who) held.delete(key);
    },
  };
}
