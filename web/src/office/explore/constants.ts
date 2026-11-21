// Tuning values for explore mode (walking the character around the island).

/**
 * Ground speeds, m/s: a fast walk and a sprint, so crossing a floor or the plaza takes seconds.
 * The walk plays the brisk clip (~1.5 m/s) about twice as quick; the run is the sprint clip (~5.4
 * to 5.8 m/s) sped up by about a third (see Character and rigTemplate's `dash`), so the feet hold.
 */
export const WALK_SPEED = 3.3;
export const RUN_SPEED = 7.8;
/** Speed changes, m/s². Up to a sprint in under half a second, and a stop just as quick. */
export const ACCELERATION = 15;
export const DECELERATION = 18;
/** Below this the character counts as standing still. */
export const IDLE_SPEED = 0.15;
/** Above this the run clip takes over from the walk clip (with a little hysteresis). */
export const RUN_CLIP_ABOVE = 4.5;
export const WALK_CLIP_BELOW = 4.0;
/** Radians per second; turning on the spot is quicker than turning at a run. */
export const TURN_RATE_SLOW = 12;
export const TURN_RATE_FAST = 7;
/** Longest frame we simulate, so a stall never teleports the character. */
export const MAX_DT = 0.1;
/** Longest horizontal move checked in one go. */
export const SUBSTEP = 0.05;
/** Ground at or below this height counts as water. */
export const WATER_MARGIN = 0.3;
/** Keep this far from tower walls (walkability only; movement slides at BODY_RADIUS). */
export const TOWER_MARGIN = 0.4;
/** The character's body is a circle of this radius: how close its centre gets to anything solid. */
export const BODY_RADIUS = 0.3;
/** Steepest rise over run the character can climb. */
export const MAX_SLOPE = 1.0;
/** Tallest step (kerb, forecourt edge) the character walks up without jumping. */
export const MAX_STEP = 0.32;
/** Largest drop the character follows without becoming airborne (kerbs going down). */
export const MAX_GROUND_SNAP = 0.34;

/** Set to false to remove jumping entirely. */
export const JUMP_ENABLED = true;
export const GRAVITY = 20;
export const JUMP_HEIGHT = 0.85;
export const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
export const AIR_CONTROL = 0.35;
/** Seconds the landing squat lasts (scaled by how hard the landing was). */
export const LANDING_TIME = 0.28;
/** Landings softer than this (m/s down) skip the squat, so stepping off a kerb doesn't bob. */
export const SOFT_LANDING = 2.6;

const deg = (d: number) => (d * Math.PI) / 180;
export const CAM = {
  /** Height of the point the camera orbits, above the feet. */
  lookHeight: 1.55,
  /** Offset to the camera's right, metres. 0 keeps the character dead centre. */
  shoulder: 0,
  defaultDist: 4.4,
  defaultPitch: deg(11),
  minPitch: deg(-25),
  maxPitch: deg(72),
  /** Keep the camera this far in front of anything it would otherwise be inside. */
  wallPadding: 0.45,
  floorClearance: 0.45,
  /** Seconds. The orbit point trails the character by this time constant (vertical is slower, so jumps don't jolt). */
  followTime: 0.05,
  followTimeVertical: 0.16,
  /** Radians per pixel of mouse movement. */
  lookSpeed: 0.0024,
  /** Seconds without mouse input before the camera starts drifting back behind a moving character. */
  recentreDelay: 1.8,
  /** Radians per second at full run. */
  recentreRate: 1.6,
} as const;

/** The camera flight between explore and world view. */
export const FLIGHT = {
  /** World view the fly-out lands on: this high above and this far out from the character. */
  outPitch: deg(42),
  outDist: 85,
  minTime: 1.0,
  maxTime: 2.0,
} as const;
