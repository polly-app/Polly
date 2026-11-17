// Where the player lands next to an agent: a free spot a short step away, facing the agent,
// never inside a wall or furniture and never on the far side of one. Pure: the caller passes
// the tests for "a body can stand here" and "nothing solid is at this point".

/** A body on a floor: position in metres and the way it faces (forward is (sin yaw, cos yaw)). */
export type Pose = { x: number; z: number; yaw: number };

export type LandingWorld = {
  /** True when a body can stand at (x, z): on the floor, clear of walls and furniture. */
  free(x: number, z: number): boolean;
  /**
   * True when nothing solid is at the point (x, z). Used to check the line between the spot and
   * the agent, so the player never lands behind a wall. Defaults to `free`.
   */
  open?(x: number, z: number): boolean;
};

export type LandingOptions = {
  /** Distances from the agent to try, nearest first, metres. */
  rings?: readonly number[];
  /** Spots to try around each ring. */
  steps?: number;
  /** The last part of the line to the agent is not checked: the agent sits in a chair at a desk. */
  agentRadius?: number;
  /** A spot known to be good (the desk's approach point), tried when no ring has a free spot. */
  fallback?: { x: number; z: number } | null;
};

export const LANDING = {
  /** A step away: close enough to talk, far enough to see the whole person. */
  rings: [1.2, 1.7, 2.3],
  steps: 12,
  agentRadius: 0.75,
  /** Spacing of the checks along the line of sight, metres. */
  sightStep: 0.2,
} as const;

/** The yaw that faces from (x, z) toward (tx, tz). */
export const yawToward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);

/** True when the straight line from `from` to the agent is clear, up to `agentRadius` from the agent. */
export function clearLine(world: LandingWorld, from: { x: number; z: number }, agent: { x: number; z: number }, agentRadius: number = LANDING.agentRadius): boolean {
  const open = world.open ?? world.free;
  const dx = agent.x - from.x;
  const dz = agent.z - from.z;
  const length = Math.hypot(dx, dz);
  const reach = length - agentRadius;
  for (let d = LANDING.sightStep; d < reach; d += LANDING.sightStep) {
    const t = d / length;
    if (!open(from.x + dx * t, from.z + dz * t)) return false;
  }
  return true;
}

/**
 * The spot to land on next to `agent`, facing it. Spots are tried on a ring around the agent,
 * the one right in front of it first, then alternating left and right round to the back; then on
 * wider rings; then the `fallback` spot. Null when nothing is free.
 */
export function landNear(agent: Pose, world: LandingWorld, options: LandingOptions = {}): Pose | null {
  const rings = options.rings ?? LANDING.rings;
  const steps = Math.max(1, options.steps ?? LANDING.steps);
  const agentRadius = options.agentRadius ?? LANDING.agentRadius;
  for (const radius of rings) {
    for (let k = 0; k < steps; k++) {
      // 0, +1, -1, +2, -2, ... steps away from straight ahead.
      const turn = k === 0 ? 0 : (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2);
      const angle = agent.yaw + (turn * Math.PI * 2) / steps;
      const x = agent.x + Math.sin(angle) * radius;
      const z = agent.z + Math.cos(angle) * radius;
      if (!world.free(x, z)) continue;
      if (!clearLine(world, { x, z }, agent, agentRadius)) continue;
      return { x, z, yaw: yawToward(x, z, agent.x, agent.z) };
    }
  }
  const f = options.fallback;
  if (f && world.free(f.x, f.z) && Math.hypot(f.x - agent.x, f.z - agent.z) > 1e-3) return { x: f.x, z: f.z, yaw: yawToward(f.x, f.z, agent.x, agent.z) };
  return null;
}
