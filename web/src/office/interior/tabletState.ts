// When the floor tablet is shown. A small reducer over what is known about the player: standing
// in the lift cabin zone, having dismissed the tablet since entering it, and riding. Pure: no
// React, Three.js or DOM imports.
//
// `shown` is always derived by `isShown`, so a later condition (the Dollhouse hides the tablet)
// is one more term there and one more field plus two events in the reducer.

export type TabletState = {
  inZone: boolean;
  /** Set by `dismiss` and `rideDone`, cleared by `leaveZone`. */
  dismissed: boolean;
  /** True while a ride runs. */
  ride: boolean;
  shown: boolean;
};

/** Movement keys carry no information for the tablet: they never change it. */
export type TabletEvent = "enterZone" | "leaveZone" | "dismiss" | "rideStart" | "rideDone" | "move";

export const INITIAL_TABLET: TabletState = { inZone: false, dismissed: false, ride: false, shown: false };

const isShown = (s: Pick<TabletState, "inZone" | "dismissed" | "ride">): boolean => s.inZone && !s.dismissed && !s.ride;

function withShown(s: Omit<TabletState, "shown">): TabletState {
  return { ...s, shown: isShown(s) };
}

/** One step of the reducer. A refused or no-op event returns the same state object. */
export function tabletReduce(state: TabletState, event: TabletEvent): TabletState {
  const next = (patch: Partial<Omit<TabletState, "shown">>): TabletState => {
    const merged = withShown({ inZone: state.inZone, dismissed: state.dismissed, ride: state.ride, ...patch });
    return merged.inZone === state.inZone && merged.dismissed === state.dismissed && merged.ride === state.ride ? state : merged;
  };
  switch (event) {
    case "enterZone":
      return next({ inZone: true });
    case "leaveZone":
      return next({ inZone: false, dismissed: false });
    case "dismiss":
      return next({ dismissed: true });
    case "rideStart":
      return state.ride ? state : next({ ride: true });
    case "rideDone":
      return next({ ride: false, dismissed: true });
    case "move":
      return state;
  }
}

/** Selecting the floor the player is on only closes the tablet; any other floor starts a ride. */
export const decideSelection = (current: number, selected: number): "dismiss" | "ride" => (current === selected ? "dismiss" : "ride");
