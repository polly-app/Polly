// The small prompt at the bottom of the screen when the player stands at the entrance of a tower
// that can't be walked into: "E Open the Design Studio". DOM, next to the tablet's own hints;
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
import { shownDesign } from "./interior/designScreen";
import { shownMedia } from "./interior/mediaScreen";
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
  const { nearScreen, nearGroup, nearTeam, fullScreen, design } = useDeptUi();
  const { data } = useDepartments();
  const hub = useHubUi();
  const theme = useTheme();
  const riding = useRideHint() === "off";
  if (!nearScreen || fullScreen || design || hub.open || riding) return null;
  // A screen opens what it shows: the Designs screen its canvas, the Video and Posters screens their
  // piece. With nothing shown yet, the studio's dashboard.
  let word = "View the studio full screen";
  if (nearGroup === "designs") word = shownDesign(data, nearScreen, nearTeam) ? "Open the canvas" : `Open ${GROUP_WORD.designs.title}`;
  else if (nearGroup) word = shownMedia(data, nearScreen, nearGroup, nearTeam) ? `Open the ${GROUP_WORD[nearGroup].one}` : `Open the ${data.departments[nearScreen]?.name ?? "studio"}`;
  return (
    <div className="pf dpt-hint" data-theme={theme} aria-live="polite">
      <kbd className="dpt-kbd">F</kbd> {word}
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
  if (!dept) return null;
  return (
    <div className="pf dpt-hint" data-theme={theme} aria-live="polite">
      <kbd className="dpt-kbd">E</kbd> Open the {dept.name}
    </div>
  );
}
