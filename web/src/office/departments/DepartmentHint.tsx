// The small prompt at the bottom of the screen when the player stands at a tower's entrance:
// "E Move a department in" or "E Open the Design Studio". DOM, next to the tablet's own hints;
// only while near one.

import { useHubUi } from "../hub/hubUi";
import { useTheme } from "../interior/themeStore";
import { useDepartments } from "./departmentStore";
import { useDeptUi } from "./deptUi";
import "./departments.css";

export function DepartmentHint() {
  const { nearPlot } = useDeptUi();
  const hub = useHubUi();
  const { data, status } = useDepartments();
  const theme = useTheme();
  if (!nearPlot || hub.open || status === "connecting") return null;
  const dept = Object.values(data.departments).find((d) => d.plotId === nearPlot);
  const text = dept ? `Open the ${dept.name}` : status === "offline" ? "Free tower (Polly's backend is not running)" : "Move a department into this tower";
  return (
    <div className="pf dpt-hint" data-theme={theme} aria-live="polite">
      <kbd className="dpt-kbd">E</kbd> {text}
    </div>
  );
}
