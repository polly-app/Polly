// A department full screen over the 3D, opened from a wall screen indoors (F) on that screen's tab.
// The same views as in the tablet: every job, and the Video, Posters, Audio and Games editors.
// Esc closes it. While it is open the mouse is free and the world hears no keys
// (`deptUi.departmentKey`).

import { useEffect, useRef } from "react";
import { armMouseLook, exploreInput, releaseMouse } from "../explore/input";
import { modeStore } from "../explore/mode";
import { useTheme } from "../interior/themeStore";
import { departmentStore, useDepartments } from "./departmentStore";
import { kindOf, waitingCount } from "./departmentState";
import { deptUi, useDeptUi } from "./deptUi";
import { StudioKeys, StudioViews } from "./editors/StudioViews";
import "../hub/hub.css";
import "../ui/puffy.css";
import "./departments.css";

export function StudioFullScreen() {
  const { fullScreen } = useDeptUi();
  const { data, notice } = useDepartments();
  const theme = useTheme();
  const root = useRef<HTMLElement>(null);
  const dept = fullScreen ? data.departments[fullScreen] : undefined;
  const kind = dept ? kindOf(data, dept) : undefined;

  useEffect(() => {
    if (!fullScreen) return;
    exploreInput.reset();
    releaseMouse(true);
    root.current?.focus({ preventScroll: true });
    return () => {
      if (modeStore.get() === "explore") armMouseLook();
    };
  }, [fullScreen]);
  // The department moved out while it was open.
  useEffect(() => {
    if (fullScreen && !dept && departmentStore.get().status === "ready") deptUi.closeFullScreen();
  }, [fullScreen, dept]);

  if (!dept || !kind) return null;
  const waiting = waitingCount(data, dept.id);
  return (
    <div className="hub-root dpt-full-root" data-theme={theme}>
      <section className="pf hub-screen dpt-layer dpt-full" ref={root} tabIndex={-1} aria-label={`${dept.name}, full screen`} data-accent={kind.look.accent}>
        <header className="dpt-head">
          <div className="dpt-title">
            <h2 className="pf-title">{dept.name}</h2>
            <p className="dpt-sub">
              {kind.residents.map((r) => `${r.name}, ${r.title.toLowerCase()}`).join(" · ")}
              {waiting ? ` · ${waiting} waiting for you` : ""}
            </p>
          </div>
          <nav className="dpt-switch-bar" aria-label="Full screen">
            <button type="button" tabIndex={-1} className="dpt-link dpt-back" onClick={() => deptUi.closeFullScreen()}>
              Back to the office <kbd className="hub-kbd">Esc</kbd>
            </button>
          </nav>
        </header>
        <div className="dpt-main">
          <StudioViews dept={dept} />
        </div>
        {notice && (
          <div className="dpt-notice" role="alert">
            {notice}
            <button type="button" className="dpt-link" tabIndex={-1} onClick={() => departmentStore.clearNotice()}>
              OK
            </button>
          </div>
        )}
        <StudioKeys dept={dept} leave="back to the office" />
      </section>
    </div>
  );
}
