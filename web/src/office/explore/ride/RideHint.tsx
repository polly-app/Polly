// The F prompt for the scooter, at the bottom of the screen with the other walk-up prompts:
// "F Ride" by a scooter, "F Pick up" by a fallen one, "F Get off" while riding.
import { useHubUi } from "../../hub/hubUi";
import { useTheme } from "../../interior/themeStore";
import { useRideHint } from "./rideController";
import "../../departments/departments.css";

const TEXT = { ride: "Ride", pickup: "Pick up", off: "Get off" } as const;

export function RideHint() {
  const hint = useRideHint();
  const hub = useHubUi();
  const theme = useTheme();
  if (!hint || hub.open) return null;
  return (
    <div className="pf dpt-hint" data-theme={theme} aria-live="polite">
      <kbd className="dpt-kbd">F</kbd> {TEXT[hint]}
    </div>
  );
}
