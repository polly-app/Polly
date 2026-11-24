// Tuning values for riding the electric scooter. Lengths in metres, times in seconds.

const deg = (d: number) => (d * Math.PI) / 180;

/** The scooter's own measurements (scripts/scooter/prep_scooter.py writes the same into the model). */
export const SCOOTER = {
  /** Front axle to rear axle. The origin is midway between them, on the ground. */
  wheelbase: 0.9,
  /** Top of the deck above the ground, where the rider's feet stand. */
  deck: 0.152,
  frontRadius: 0.125,
  rearRadius: 0.105,
  /** Each wheel collides as a circle of this radius, centred over its axle. */
  bodyRadius: 0.3,
} as const;

export const RIDE = {
  /** Top speed on paving, m/s (29 km/h), and in sport mode (Shift, 40 km/h). */
  topSpeed: 8,
  sportSpeed: 11,
  /** Downhill can run this far past top speed before the motor brakes it. */
  overspeed: 2,
  /** Motor pick-up from a standstill, m/s²; it falls off toward top speed. */
  accel: 4,
  sportAccel: 5,
  /** Full brakes, m/s², eased in over `brakeRise`. */
  brake: 6.5,
  brakeRise: 0.15,
  /** Coasting losses: rolling resistance and motor braking (m/s²), air drag (per m/s, squared). */
  rolling: 0.35,
  regen: 0.25,
  airDrag: 0.008,
  /** Backing up: held brake at a standstill pushes back at this speed. */
  reverseSpeed: 1,
  reverseAccel: 2,
  /** Gravity used for slopes and lean (the real one), and for hops and falls (the game's). */
  g: 9.81,
  fallGravity: 20,

  /** Grass and bare ground: share of top speed and extra drag. Sand by the shore: the same. */
  grassTop: 0.55,
  grassDrag: 1.2,
  sandTop: 0.4,
  sandDrag: 2,

  /** Steering: the bar's widest angle (slow), how fast it turns and recentres (rad/s). */
  maxSteer: deg(35),
  minSteer: deg(4),
  steerRate: 2.6,
  steerReturn: 3.6,
  /** Sideways grip the steering limit keeps to, m/s² (leans about 31° at the limit). */
  lateralGrip: 6,
  /** Lean: the cap, and its spring (natural frequency rad/s, damping ratio). */
  maxLean: deg(32),
  leanFreq: 11,
  leanDamping: 0.55,

  /** Steps the wheels roll over (sidewalk edges), the tallest a hop clears, the deepest drop ridden off. */
  rollStep: 0.16,
  hopStep: 0.35,
  maxDrop: 0.7,
  /** Steepest slope (rise over run) the scooter climbs. */
  maxSlope: 0.3,
  hopHeight: 0.32,

  /** Water: the speed eases to zero by this far before the water line; looks this far ahead. */
  waterStop: 0.35,
  waterLook: 10,
  /** Head-on hits: above `jolt` a lurch, above `throwOff` the rider is thrown. */
  jolt: 3,
  throwOff: 7,

  /** Suspension: spring (rad/s) and damping, and how far it can move (m). */
  suspFreq: 16,
  suspDamping: 0.45,
  suspTravel: 0.05,
  /** Nose dip per m/s² of braking, and squat per m/s² of pick-up (radians). */
  dive: 0.0055,
  squat: 0.0035,

  maxDt: 0.1,
  substep: 0.05,
} as const;

/** The follow camera while riding. */
export const RIDE_CAMERA = {
  dist: 5.2,
  pitch: deg(9),
  /** Extra height of the look point (the rider stands on the deck). */
  lift: 0.2,
  /** Seconds without mouse input before swinging back behind the scooter, and how fast. */
  recentreDelay: 0.6,
  recentreRate: 3,
  /** Look point shift toward the inside of a turn, metres per rad/s of turning. */
  turnLook: 0.9,
  /** Field of view widening at top speed, degrees. */
  fovBoost: 6,
} as const;

/** How long the on and off moves take. */
export const MOUNT_TIME = 1.1;
export const DISMOUNT_TIME = 0.9;
export const PICKUP_TIME = 0.6;
/** Below this the rider can step straight off; above it F brakes first. */
export const DISMOUNT_SPEED = 1;
/** How close the player must stand to a scooter for F Ride. */
export const RIDE_REACH = 1.6;
