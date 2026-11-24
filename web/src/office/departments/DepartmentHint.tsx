// The small prompt at the bottom of the screen when the player stands at a tower's entrance:
// "E Move a department in" or "E Open the Design Studio". DOM, next to the tablet's own hints;
// only while near one.

import { useEffect } from "react";
import { useHubUi } from "../hub/hubUi";
import { useTheme } from "../interior/themeStore";
import { departmentStore, useDepartments } from "./departmentStore";
import { useDeptUi } from "./deptUi";
import { StudioFullScreen } from "./StudioFullScreen";
import { DesignEditorHost } from "./designs/DesignEditorHost";
import { useTowerVisit } from "../interior/towerVisit";
import { GROUP_WORD } from "./work";
import { useRideHint } from "../explore/ride/rideController";
import "./departments.css";

/** The kit's DOM over the world: the E prompt at a tower, the F prompt at a wall screen, and a
 * canvas opened full screen. */
export function DepartmentHint() {
  // Connect as soon as the page is up, not when the 3D world has loaded.
  useEffect(() => departmentStore.start(), []);
  return (
    <>
      <PlotHint />
      <ScreenHint />
      <StudioFullScreen />
      <DesignEditorHost />
      <TowerFade />
    </>
  );
}

/** The fade while the player is put into a department's tower or taken out of it (interior/towerVisit.ts). */
function TowerFade() {
  const { dark } = useTowerVisit();
  const theme = useTheme();
  return <div className="pf dpt-fade" data-theme={theme} data-dark={dark || undefined} aria-hidden="true" />;
}

function ScreenHint() {
  const { nearScreen, nearGroup, fullScreen } = useDeptUi();
  const hub = useHubUi();
  const theme = useTheme();
  const riding = useRideHint() === "off";
  if (!nearScreen || fullScreen || hub.open || riding) return null;
  return (
    <div className="pf dpt-hint" data-theme={theme} aria-live="polite">
      <kbd className="dpt-kbd">F</kbd> {nearGroup ? `Open ${GROUP_WORD[nearGroup].title}` : "View the studio full screen"}
    </div>
  );
}

function PlotHint() {
  const { nearPlot } = useDeptUi();
  const hub = useHubUi();
  const { data, status } = useDepartments();
  const theme = useTheme();
  const riding = useRideHint() === "off";
  if (!nearPlot || hub.open || status === "connecting" || riding) return null;
  const dept = Object.values(data.departments).find((d) => d.plotId === nearPlot);
  const text = dept ? `Open the ${dept.name}` : status === "offline" ? "Free tower (Polly's backend is not running)" : "Move a department into this tower";
  return (
    <div className="pf dpt-hint" data-theme={theme} aria-live="polite">
      <kbd className="dpt-kbd">E</kbd> {text}
    </div>
  );
}
