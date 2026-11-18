// Table tennis constants. Units are metres, seconds, radians.
//
// The table frame: origin on the floor under the table's centre, +y up, x along the table's
// length (seat 0 stands at the -x end, seat 1 at the +x end), z across it. The net is the plane
// x = 0. In the HQ this is the `gameTable` placement on the Amenity floor (level 26) at HQ-local
// (10.1, 0) with rot 0, so table x is HQ-local x - 10.1 and table z is HQ-local z (see design.md).

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

// --- Table (matches FURNITURE_SIZE.gameTable in office/interior/furniture.ts) ----------------
export const TABLE_L = 2.74;
export const TABLE_W = 1.525;
export const TABLE_HALF_L = TABLE_L / 2;
export const TABLE_HALF_W = TABLE_W / 2;
/** Height of the playing surface. */
export const TABLE_Y = 0.76;
/** Net height above the playing surface; the net top is TABLE_Y + NET_H = 0.9125 m. */
export const NET_H = 0.1525;
/** How far the net reaches past each side line. */
export const NET_OVERHANG = 0.1525;

// --- Ball ------------------------------------------------------------------------------------
export const BALL_R = 0.02;
export const GRAVITY = 9.81;
/** Quadratic drag: acceleration -DRAG_K * |v| * v (rho * Cd * A / 2m for a 2.7 g, 40 mm ball). */
export const DRAG_K = 0.14;
/** Vertical restitution off the table top. */
export const TABLE_E = 0.88;
/** Share of the along-table speed kept through a table bounce (friction, no spin in v1). */
export const TABLE_KEEP = 0.92;
/** Below this upward speed after a table bounce the ball just rolls (no more bounces). */
export const REST_VY = 0.15;
/** Share of the along-table speed kept when the ball clips the net top and rolls over. */
export const NET_CLIP_KEEP = 0.45;
/** Restitution off the net mesh when the ball is stopped by it. */
export const NET_E = 0.1;
/** Restitution off the floor (a dead ball only). */
export const FLOOR_E = 0.5;
/** A ball this far from the table centre (x or z) is out, whatever its height. */
export const FAR_X = 6;
export const FAR_Z = 5;
/** Top ball speed (a hard smash is about 25 m/s). */
export const BALL_MAX_SPEED = 25;

// --- Paddle ----------------------------------------------------------------------------------
/** A paddle is a disc of this radius. */
export const PADDLE_R = 0.08;
/** Top paddle speed; a claim's velocity and a paddle's travel between inputs are capped by it. */
export const PADDLE_MAX_SPEED = 12;
/** Restitution of the ball off the paddle face (relative normal speed). */
export const PADDLE_E = 0.85;
/** Share of the relative along-face speed kept through a hit. */
export const PADDLE_KEEP = 0.75;
/**
 * Aim help for a shot that would miss: how far its velocity is pulled toward the ideal arc onto
 * the right half (0 = pure reflection, 1 = the ideal arc). A shot that already lands is left
 * alone, so the paddle still sets speed, side and depth. Blending velocities rarely gives a shot
 * that lands (the in-between is not an arc that lands), so values under 1 mostly mean "less help";
 * tune after play.
 */
export const AIM_HELP = 1;

/**
 * Each seat's paddle box, before mirroring: lateral half-width (z), height range (y), and range
 * behind the end line (along the seat's own -x for seat 0).
 */
export const BOX_HALF_Z = 1.0;
export const BOX_MIN_Y = 0.8;
export const BOX_MAX_Y = 1.5;
export const BOX_BEHIND_MIN = 0.2;
export const BOX_BEHIND_MAX = 0.7;

// --- Claims (hit checks) ---------------------------------------------------------------------
/** Extra reach on top of PADDLE_R + BALL_R for a claimed hit. */
export const REACH_TOL = 0.12;
/** A claim may be this old (ms), plus the seat's slack. */
export const CLAIM_MAX_AGE_MS = 250;
/** A claim may be this many ticks ahead of the server. */
export const CLAIM_MAX_AHEAD = 2;
/** Input period the reach check allows for on top of the time since the last input. */
export const INPUT_GAP_S = 2 / 30;

// --- Match flow ------------------------------------------------------------------------------
export const POINTS_TO_WIN = 11;
export const WIN_BY = 2;
/** Ticks the server holds the ball before tossing it. */
export const HOLD_TICKS = 60;
/** Ticks between a point and the next serve. Longer than the point grace (at most 250 ms). */
export const DEAD_TICKS = 72;
/** Where the held ball sits: this far ahead of the paddles' rest depth, and up from the paddle. */
export const HOLD_AHEAD = 0.1;
export const HOLD_UP = 0.12;
/** Toss speed range; the seed picks within it. */
export const TOSS_VY_MIN = 2.3;
export const TOSS_VY_MAX = 2.8;

/** History kept for claims: the claim window plus room for a phone's delay. */
export const HISTORY_TICKS = Math.ceil(((CLAIM_MAX_AGE_MS + 250) / 1000) * TICK_HZ) + CLAIM_MAX_AHEAD + 2;

/** +1 for seat 0 (faces +x), -1 for seat 1 (faces -x): the direction a seat hits toward. */
export const facing = (seat: number): 1 | -1 => (seat === 0 ? 1 : -1);
