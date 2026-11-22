// "F Open This week in the office" (or "F Choose a space for this screen") while the player stands at
// a space screen, with the tablet closed. The same small prompt as the walls' hints.

import { useHubUi } from "../../hub/hubUi";
import { useTheme } from "../../interior/themeStore";
import { useNearSpaceScreen } from "./spaceScreenUi";
import "../../departments/departments.css";

export function SpaceScreenHint() {
  const near = useNearSpaceScreen();
  const hub = useHubUi();
  const theme = useTheme();
  if (!near || hub.open) return null;
  return (
    <div className="pf dpt-hint" data-theme={theme} aria-live="polite">
      <kbd className="dpt-kbd">F</kbd> {near.spaceId ? `Open ${near.title}` : "Choose a space for this screen"}
    </div>
  );
}
