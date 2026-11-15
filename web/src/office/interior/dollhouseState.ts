// The Dollhouse state machine: how the camera mode, "the player is inside the HQ" and "a lift ride
// is running" fit together. Pure: no React, Three.js or browser APIs, so it runs in Node tests.
//
// The Dollhouse is not stored. It is derived: the world view while the interior is active.
// A ride can only exist while the mode is "explore" inside the HQ (the Ride_Gate), so the
// invariant is `ride => interiorActive && mode === "explore"`. With `interiorActive` false the
// reducer reproduces the original mode store: any mode request is accepted.

export type DollMode = "explore" | "world";

export type ModeCtx = {
  mode: DollMode;
  /** The player is inside the HQ. */
  interiorActive: boolean;
  /** A lift ride is running. */
  ride: boolean;
};

export type DollEvent =
  | "worldRequest"
  | "exploreRequest"
  | "focus"
  | "enter"
  | "exit"
  | "rideStart"
  | "rideEnd"
  | "errorExit";

/** The Dollhouse is the world view while the player is inside the HQ. */
export const isDollhouse = (mode: DollMode, interiorActive: boolean): boolean => interiorActive && mode === "world";

/** A request for the world view is ignored only during a ride inside the HQ. */
export const worldRequestAllowed = (ctx: ModeCtx): boolean => !(ctx.interiorActive && ctx.ride);

/** A ride starts only inside the HQ, in explore mode (so never in the Dollhouse), and one at a time. */
export const rideStartAllowed = (ctx: ModeCtx): boolean => ctx.interiorActive && ctx.mode === "explore" && !ctx.ride;

export function step(ctx: ModeCtx, event: DollEvent): ModeCtx {
  switch (event) {
    case "worldRequest":
      return worldRequestAllowed(ctx) && ctx.mode !== "world" ? { ...ctx, mode: "world" } : ctx;
    case "exploreRequest":
    case "focus":
      return ctx.mode !== "explore" ? { ...ctx, mode: "explore" } : ctx;
    case "enter":
      return ctx.mode === "explore" && !ctx.interiorActive ? { ...ctx, interiorActive: true } : ctx;
    case "exit":
      return ctx.interiorActive && !isDollhouse(ctx.mode, ctx.interiorActive) && !ctx.ride ? { ...ctx, interiorActive: false } : ctx;
    case "rideStart":
      return rideStartAllowed(ctx) ? { ...ctx, ride: true } : ctx;
    case "rideEnd":
      return ctx.ride ? { ...ctx, ride: false } : ctx;
    case "errorExit":
      return { mode: "explore", interiorActive: false, ride: false };
  }
}
