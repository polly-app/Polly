// What an agent does on its floor, frame by frame. Pure: no React, Three.js or DOM imports, so it
// runs in tests. One `AgentBrain` per agent on the mounted floor.
//
// A busy agent works at its desk: it walks there if it is elsewhere, sits down and stays. An idle
// agent gets up and spends its time around the floor: on a sofa or an armchair, at a meeting
// table, at the kitchen counter, looking over a colleague's shoulder, or back at its own desk for
// a while. It walks real paths (see nav.ts) and never takes a seat someone else has claimed.
// (The office keeps every agent with a desk busy, so staff stay put; see agents/stateBody.ts.)
//
// A meeting overrides all of that (`meetAt`, `standAt`): the user sat down with the agent, so it
// is seated across from them at once, or gets up and walks to the seat it was called to, and holds
// it until it is let go (`letGo`), then walks back to its desk.
//
// Sitting down has no clip in the Rocketbox library, so it is staged: the agent walks round the
// chair to a standing point beside or in front of the seat (`seatWay`), turns to face the way it
// will sit, steps across, then lowers into the seat while the character cross-fades from standing
// to seated (`pose.sit` follows the same curve). Getting up runs the same steps backwards. The
// body never slides through the chair and never sinks into the floor.

import { clearLine, findPath, type Point } from "./nav";
import type { Desk, FloorLayout, Spot } from "./types";

export type AgentClip = "idle" | "talk" | "walk" | "phone" | "sit" | "wave";
/** A clip held while standing by the desk (see `setStance`). */
export type StanceClip = "idle" | "talk" | "wave" | "phone";

/**
 * Where the body is: HQ-local (x, z), the way it faces, how far above the floor its seat is (`y`,
 * 0 standing), and how far into the seated pose it is (`sit`, 0 standing to 1 seated).
 */
export type Pose = { x: number; z: number; yaw: number; y: number; sit: number };

/** Walking speed: the walk clip covers about 0.98 m per second, so the feet do not slide. */
export const AGENT_WALK_SPEED = 0.98;
const TURN_RATE = 5.5; // radians per second
/** Settling at a standing spot (turning to face it). */
const SETTLE_TIME = 0.7;
/** Sitting down or getting up, from the standing point to the seat. */
export const SEAT_TIME = 1.3;
/** Share of SEAT_TIME spent stepping across before the body starts to lower (and the clip fades to sit). */
export const SEAT_STEP = 0.3;
const DESK_SEAT_Y = 0.47;
/** How far to the side of a desk chair an agent stands before sitting (clear of the chair and the neighbours). */
const DESK_SIDE = 0.65;
/** How far in front of a sofa or an armchair an agent stands before sitting back into it. */
const SPOT_FRONT = [0.45, 0.6];

type Target =
  | { kind: "desk" }
  | { kind: "spot"; spot: Spot; key: string }
  /** Standing at a point (by a colleague's desk), facing `yaw`. */
  | { kind: "stand"; x: number; z: number; yaw: number; clip: AgentClip };

/** How a seat is reached from its approach point: waypoints (`via`), then the standing point. */
type SeatWay = { via: Point[]; stand: Point };

type Phase =
  | { kind: "rest"; target: Target; until: number }
  /** Getting up: seat to standing point; then out along `exit` (ending at the approach point). */
  | { kind: "rise"; t: number; from: Pose; to: Pose; exit: Point[] }
  | { kind: "walk"; path: Point[]; i: number; target: Target }
  /** At the standing point by a seat, turning to face the way it will sit. */
  | { kind: "turn"; target: Target }
  /** Stepping across and lowering into the seat. */
  | { kind: "lower"; t: number; from: Pose; to: Pose; target: Target }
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
const clamp01 = (t: number) => Math.min(Math.max(t, 0), 1);
const spotKey = (s: Spot) => `${s.x.toFixed(2)},${s.z.toFixed(2)}`;
const lerpPose = (a: Pose, b: Pose, t: number): Pose => ({
  x: a.x + (b.x - a.x) * t,
  z: a.z + (b.z - a.z) * t,
  yaw: a.yaw + wrap(b.yaw - a.yaw) * t,
  y: a.y + (b.y - a.y) * t,
  sit: a.sit + (b.sit - a.sit) * t,
});
/**
 * The body between standing (`stand`) and seated (`seat`) at `u` (0 standing, 1 seated): it steps
 * across first, then lowers. The same curve run backwards gets it up.
 */
export function seatBlend(stand: Pose, seat: Pose, u: number): Pose {
  const across = smooth(clamp01(u / 0.6));
  const down = smooth(clamp01((u - SEAT_STEP) / (1 - SEAT_STEP)));
  return {
    x: stand.x + (seat.x - stand.x) * across,
    z: stand.z + (seat.z - stand.z) * across,
    yaw: stand.yaw + wrap(seat.yaw - stand.yaw) * across,
    y: seat.y * down,
    sit: down,
  };
}

export class AgentBrain {
  pose: Pose;
  clip: AgentClip = "idle";
  private phase: Phase;
  private time = 0;
  private holding: string | null = null;
  /** Where a meeting holds the agent (a seat, or a standing point), over its duties. */
  private meet: Target | null = null;
  /** Every target a meeting ever set: one still occupied after its meeting ended is left soon. */
  private readonly meetTargets = new WeakSet<Target>();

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

  /**
   * Holds the agent at `spot` (a seat) for a meeting with the user. `now`: it is seated there at
   * once (a cut in the talk scene); otherwise it gets up from wherever it is and walks there.
   */
  meetAt(spot: Spot, now = false): void {
    const target: Target = { kind: "spot", spot, key: `meet:${spotKey(spot)}` };
    this.hold(target, now);
  }

  /**
   * Holds the agent at a seat `spot` for a meeting, putting it on its feet right beside the seat at
   * once (it was called there: no walk across the building), from where it turns and sits down.
   * Returns where it now stands, or null when the spot is not a seat (it is then put on it).
   */
  appearBeside(spot: Spot): Point | null {
    const target: Target = { kind: "spot", spot, key: `meet:${spotKey(spot)}` };
    this.meet = target;
    this.meetTargets.add(target);
    this.claim(target.key);
    if (!this.isSeat(target)) {
      this.pose = this.restPose(target);
      this.phase = { kind: "rest", target, until: Infinity };
      this.clip = this.restClip(target);
      return null;
    }
    const { stand } = this.seatWay(target);
    // Facing the chair: the turn into the seat's own facing, then the lowering, follow.
    this.pose = { x: stand[0], z: stand[1], yaw: Math.atan2(spot.x - stand[0], spot.z - stand[1]), y: 0, sit: 0 };
    this.phase = { kind: "turn", target };
    this.clip = "idle";
    return stand;
  }

  /** Holds the agent standing at a point (`now`: put there at once), facing `yaw`. */
  standAt(x: number, z: number, yaw: number, now = false): void {
    this.hold({ kind: "stand", x, z, yaw, clip: "idle" }, now);
  }

  /** Ends a meeting: after a beat the agent gets up and goes back to its desk. */
  letGo(): void {
    if (!this.meet) return;
    const was = this.meet;
    this.meet = null;
    const p = this.phase;
    if (p.kind === "rest" && p.target === was) p.until = this.time + 0.35;
    else if (p.kind === "walk" && p.target === was) this.leave();
  }

  /** True while a meeting holds the agent and it has arrived (seated, or standing at its point). */
  get settled(): boolean {
    return this.meet !== null && this.phase.kind === "rest" && this.phase.target === this.meet;
  }

  /** True while the agent sits at its own desk with no meeting on. */
  get atDesk(): boolean {
    return this.meet === null && this.phase.kind === "rest" && this.phase.target.kind === "desk";
  }

  private hold(target: Target, now: boolean): void {
    this.meet = target;
    this.meetTargets.add(target);
    if (target.kind === "spot") this.claim(target.key);
    if (now) {
      if (this.holding && (target.kind !== "spot" || this.holding !== target.key)) this.ctx.release(this.holding, this.id);
      if (target.kind !== "spot") this.holding = null;
      this.pose = this.restPose(target);
      this.phase = { kind: "rest", target, until: Infinity };
      this.clip = this.restClip(target);
      return;
    }
    const p = this.phase;
    // Resting: get up now. Walking: turn toward the meeting. Mid-sit or mid-rise: finish that
    // first; the next rest sees the meeting and leaves at once.
    if (p.kind === "rest") p.until = this.time;
    else if (p.kind === "walk") this.goTo(target);
  }

  /** Advances the agent by `dt` seconds. */
  update(dt: number): void {
    this.time += dt;
    const p = this.phase;
    switch (p.kind) {
      case "rest": {
        // A meeting called elsewhere, or one that ended while the agent was still in its seat.
        const elsewhere = this.meet !== null && p.target !== this.meet;
        const over = this.meet === null && this.meetTargets.has(p.target);
        if (over) p.until = Math.min(p.until, this.time + 0.35);
        if (this.time < p.until && !elsewhere) return;
        if (p.target === this.meet) return;
        if (this.isSeat(p.target)) {
          const way = this.seatWay(p.target);
          const from = { ...this.pose };
          const to: Pose = { x: way.stand[0], z: way.stand[1], yaw: from.yaw, y: 0, sit: 0 };
          const exit = [...way.via].reverse();
          exit.push(this.approachOf(p.target));
          this.phase = { kind: "rise", t: 0, from, to, exit };
          this.clip = "idle";
        } else this.leave();
        return;
      }
      case "rise": {
        p.t = Math.min(p.t + dt / SEAT_TIME, 1);
        // The seated-to-standing curve run backwards: up first, then the step out.
        this.pose = seatBlend(p.to, p.from, 1 - p.t);
        if (p.t >= 1) this.leave([[p.to.x, p.to.z], ...p.exit]);
        return;
      }
      case "turn": {
        const want = this.restPose(p.target).yaw;
        const diff = wrap(want - this.pose.yaw);
        const step = TURN_RATE * dt;
        if (Math.abs(diff) > step) {
          this.pose.yaw = wrap(this.pose.yaw + Math.sign(diff) * step);
          return;
        }
        this.pose.yaw = want;
        this.phase = { kind: "lower", t: 0, from: { ...this.pose }, to: this.restPose(p.target), target: p.target };
        return;
      }
      case "lower": {
        p.t = Math.min(p.t + dt / SEAT_TIME, 1);
        this.pose = seatBlend(p.from, p.to, p.t);
        if (p.t >= SEAT_STEP) this.clip = "sit";
        if (p.t >= 1) {
          this.pose = { ...p.to };
          this.phase = { kind: "rest", target: p.target, until: this.time + this.restLength(p.target) };
        }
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
          this.phase = this.isSeat(p.target)
            ? { kind: "turn", target: p.target }
            : { kind: "settle", t: 0, from: { ...this.pose }, to: this.restPose(p.target), target: p.target };
          this.clip = "idle";
        }
        return;
      }
      case "settle": {
        p.t = Math.min(p.t + dt / SETTLE_TIME, 1);
        this.pose = lerpPose(p.from, p.to, smooth(p.t));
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

  /** Heads for the next place; `lead` is the way out of a seat (standing point to approach point). */
  private leave(lead?: Point[]): void {
    const keep = this.meet?.kind === "spot" ? this.meet.key : null;
    if (this.holding && this.holding !== keep) {
      this.ctx.release(this.holding, this.id);
      this.holding = null;
    }
    this.goTo(this.dutyTarget() ?? this.pickIdleTarget(false), lead);
  }

  /** Where the agent must be: a meeting, standing by its desk (a stance), seated at it (busy), or null. */
  private dutyTarget(): Target | null {
    if (this.meet) return this.meet;
    if (!this.desk) return null;
    if (this.stance) {
      // Beside the chair, back to the desk, so the wave faces the room.
      const [x, z] = this.desk.approach;
      return { kind: "stand", x, z, yaw: this.desk.facing + Math.PI, clip: this.stance };
    }
    return this.busy ? { kind: "desk" } : null;
  }

  private goTo(target: Target, lead?: Point[]): void {
    const [tx, tz] = this.approachOf(target);
    const start: Point = lead?.length ? lead[lead.length - 1] : [this.pose.x, this.pose.z];
    const found = findPath(this.ctx.layout, start, [tx, tz]);
    if (!found) {
      // Nowhere to go from here: stand a moment and think again.
      this.release(target);
      this.phase = { kind: "rest", target: { kind: "stand", x: this.pose.x, z: this.pose.z, yaw: this.pose.yaw, clip: "idle" }, until: this.time + 2 };
      this.clip = "idle";
      return;
    }
    const path: Point[] = [[this.pose.x, this.pose.z], ...(lead ?? []), ...found.slice(1)];
    // Into a seat: round the chair to the standing point.
    if (this.isSeat(target)) {
      const way = this.seatWay(target);
      path.push(...way.via, way.stand);
    }
    this.phase = { kind: "walk", path: dedupe(path), i: 1, target };
  }

  /**
   * How to reach a seat from its approach point. A desk chair is approached from behind, so the
   * agent goes round it and stands beside it (either side, whichever is clear). A sofa or an
   * armchair is approached from the front: the agent stands just in front of it. Falls back to
   * the approach point itself when nothing closer is clear.
   */
  private seatWay(t: Target): SeatWay {
    const a = this.approachOf(t);
    const { layout } = this.ctx;
    if (t.kind === "desk" && this.desk) {
      const [sx, sz] = this.desk.seat;
      const f: Point = [Math.sin(this.desk.facing), Math.cos(this.desk.facing)];
      // Try the agent's preferred side first, so it is the same every time.
      const first = hashSide(this.id);
      for (const sign of [first, -first]) {
        const side: Point = [f[1] * sign, -f[0] * sign];
        const via: Point = [sx + side[0] * DESK_SIDE - f[0] * 0.55, sz + side[1] * DESK_SIDE - f[1] * 0.55];
        const stand: Point = [sx + side[0] * DESK_SIDE, sz + side[1] * DESK_SIDE];
        if (clearLine(layout, a, via) && clearLine(layout, via, stand)) return { via: [via], stand };
      }
      return { via: [], stand: a };
    }
    if (t.kind === "spot") {
      const s = t.spot;
      if (s.stand) return { via: [], stand: [s.stand[0], s.stand[1]] };
      const f: Point = [Math.sin(s.yaw), Math.cos(s.yaw)];
      for (const d of SPOT_FRONT) {
        const stand: Point = [s.x + f[0] * d, s.z + f[1] * d];
        if (clearLine(layout, a, stand)) return { via: [], stand };
      }
    }
    return { via: [], stand: a };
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
    if (t.kind === "desk" && this.desk) return { x: this.desk.seat[0], z: this.desk.seat[1], yaw: this.desk.facing, y: DESK_SEAT_Y, sit: 1 };
    if (t.kind === "spot") {
      const seated = t.spot.pose === "sit";
      return { x: t.spot.x, z: t.spot.z, yaw: t.spot.yaw, y: seated ? (t.spot.seatY ?? DESK_SEAT_Y) : 0, sit: seated ? 1 : 0 };
    }
    if (t.kind === "stand") return { x: t.x, z: t.z, yaw: t.yaw, y: 0, sit: 0 };
    return { x: this.pose.x, z: this.pose.z, yaw: this.pose.yaw, y: 0, sit: 0 };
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
    if (t === this.meet) return Infinity;
    if (t.kind === "desk" && this.busy) return Infinity;
    // Holding a stance by the desk lasts until the stance is cleared.
    if (t.kind === "stand" && this.stance && t.clip === this.stance) return Infinity;
    if (t.kind === "desk") return 10 + this.rng() * 15;
    return 8 + this.rng() * 16;
  }
}

/** Drops points that repeat the one before (a walk leg of zero length). */
function dedupe(path: Point[]): Point[] {
  return path.filter((p, i) => i === 0 || Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) > 1e-3);
}

/** Which side of its desk chair an agent prefers (+1 or -1), fixed per agent. */
function hashSide(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return h & 1 ? 1 : -1;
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
